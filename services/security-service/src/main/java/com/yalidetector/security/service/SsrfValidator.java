package com.yalidetector.security.service;

import org.springframework.stereotype.Service;

import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

@Service
public class SsrfValidator {

    public record ValidationOutcome(boolean valid, String reason) {}

    public ValidationOutcome validateUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return new ValidationOutcome(true, "No URL provided.");
        }

        URI uri;
        try {
            uri = new URI(rawUrl.trim());
        } catch (URISyntaxException ex) {
            return new ValidationOutcome(false, "Malformed URL syntax.");
        }

        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            return new ValidationOutcome(false, "Only http:// and https:// URLs are permitted.");
        }

        String host = uri.getHost();
        if (host == null || host.isBlank()) {
            return new ValidationOutcome(false, "URL hostname is missing.");
        }

        String lowerHost = host.toLowerCase(Locale.ROOT);
        if ("localhost".equals(lowerHost)
            || "0.0.0.0".equals(lowerHost)
            || "metadata.google.internal".equals(lowerHost)
            || lowerHost.endsWith(".local")
            || lowerHost.endsWith(".internal")) {
            return new ValidationOutcome(false, "Private, loopback, and metadata hostnames are blocked.");
        }

        if (isPrivateOrReservedIpLiteral(lowerHost)) {
            return new ValidationOutcome(false, "Private or loopback IP literals are blocked by SSRF policy.");
        }

        try {
            InetAddress address = InetAddress.getByName(lowerHost);
            if (address.isAnyLocalAddress()
                || address.isLoopbackAddress()
                || address.isLinkLocalAddress()
                || address.isSiteLocalAddress()
                || address.isMulticastAddress()) {
                return new ValidationOutcome(false, "Resolved address falls inside a restricted network range.");
            }
        } catch (Exception ignored) {
            // Hostname may not resolve in isolated security containers; literal rules already enforced.
        }

        return new ValidationOutcome(true, "External URL passed SSRF checks.");
    }

    private boolean isPrivateOrReservedIpLiteral(String host) {
        String clean = host.replaceAll("^\\[|\\]$", "");
        if ("::1".equals(clean) || clean.startsWith("fe80:") || clean.startsWith("fc") || clean.startsWith("fd")) {
            return true;
        }
        String[] octets = clean.split("\\.");
        if (octets.length != 4) {
            return false;
        }
        try {
            int a = Integer.parseInt(octets[0]);
            int b = Integer.parseInt(octets[1]);
            if (a == 10 || a == 127 || a == 0) return true;
            if (a == 169 && b == 254) return true;
            if (a == 172 && b >= 16 && b <= 31) return true;
            if (a == 192 && b == 168) return true;
            if (a == 100 && b >= 64 && b <= 127) return true;
        } catch (NumberFormatException ignored) {
            return false;
        }
        return false;
    }
}
