package com.yalidetector.security.config;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;

@Component
public class HmacServiceAuthFilter extends OncePerRequestFilter {

    private static final long MAX_SKEW_MS = 5L * 60L * 1000L;

    @Value("${yali.security.hmac-secret:dev-internal-hmac-change-in-production}")
    private String hmacSecret;

    @Override
    protected void doFilterInternal(
        HttpServletRequest request,
        HttpServletResponse response,
        FilterChain filterChain
    ) throws ServletException, IOException {
        String path = request.getRequestURI();
        if ("/internal/security/health".equals(path)) {
            filterChain.doFilter(request, response);
            return;
        }

        byte[] rawBody = request.getInputStream().readAllBytes();
        String bodyString = new String(rawBody, StandardCharsets.UTF_8);

        String serviceName = request.getHeader("X-Service-Name");
        String timestampHeader = request.getHeader("X-Service-Timestamp");
        String signatureHeader = request.getHeader("X-Service-Signature");

        if (serviceName == null || serviceName.isBlank()
            || timestampHeader == null || signatureHeader == null) {
            response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Missing internal service authentication headers.");
            return;
        }

        long timestamp;
        try {
            timestamp = Long.parseLong(timestampHeader);
        } catch (NumberFormatException ex) {
            response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Invalid service timestamp.");
            return;
        }

        if (Math.abs(System.currentTimeMillis() - timestamp) > MAX_SKEW_MS) {
            response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Internal service signature expired.");
            return;
        }

        if (!verifyHmac(serviceName, timestampHeader, bodyString, signatureHeader)) {
            response.sendError(HttpServletResponse.SC_UNAUTHORIZED, "Invalid internal service HMAC signature.");
            return;
        }

        UsernamePasswordAuthenticationToken auth = new UsernamePasswordAuthenticationToken(
            serviceName,
            null,
            List.of(new SimpleGrantedAuthority("ROLE_INTERNAL_SERVICE"))
        );
        SecurityContextHolder.getContext().setAuthentication(auth);

        HttpServletRequest wrappedRequest = new CachedBodyHttpServletRequest(request, rawBody);
        filterChain.doFilter(wrappedRequest, response);
    }

    private boolean verifyHmac(String serviceName, String timestamp, String payload, String providedHex) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            SecretKeySpec keySpec = new SecretKeySpec(hmacSecret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
            mac.init(keySpec);
            String canonical = serviceName + ":" + timestamp + ":" + payload;
            byte[] expected = mac.doFinal(canonical.getBytes(StandardCharsets.UTF_8));
            byte[] provided = HexFormat.of().parseHex(providedHex.trim());
            return MessageDigest.isEqual(expected, provided);
        } catch (Exception ex) {
            return false;
        }
    }

    private static class CachedBodyHttpServletRequest extends HttpServletRequestWrapper {
        private final byte[] cachedBody;

        CachedBodyHttpServletRequest(HttpServletRequest request, byte[] cachedBody) {
            super(request);
            this.cachedBody = cachedBody;
        }

        @Override
        public ServletInputStream getInputStream() {
            ByteArrayInputStream bais = new ByteArrayInputStream(cachedBody);
            return new ServletInputStream() {
                @Override
                public boolean isFinished() {
                    return bais.available() == 0;
                }

                @Override
                public boolean isReady() {
                    return true;
                }

                @Override
                public void setReadListener(ReadListener readListener) {
                }

                @Override
                public int read() {
                    return bais.read();
                }
            };
        }
    }
}
