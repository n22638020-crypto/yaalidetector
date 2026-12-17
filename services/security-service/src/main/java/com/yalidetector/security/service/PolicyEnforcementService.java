package com.yalidetector.security.service;

import com.yalidetector.security.dto.PolicyValidationRequest;
import com.yalidetector.security.dto.PolicyValidationResponse;
import org.springframework.stereotype.Service;

import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@Service
public class PolicyEnforcementService {

    private static final Set<String> ALLOWED_ROLES = Set.of("USER", "ANALYST", "ADMIN");
    private static final Set<String> ALLOWED_MODES = Set.of("url", "file", "claim");
    private static final long MAX_PAYLOAD_BYTES = 26L * 1024L * 1024L;

    private final InputSanitizer sanitizer;
    private final SsrfValidator ssrfValidator;

    public PolicyEnforcementService(InputSanitizer sanitizer, SsrfValidator ssrfValidator) {
        this.sanitizer = sanitizer;
        this.ssrfValidator = ssrfValidator;
    }

    public PolicyValidationResponse evaluate(PolicyValidationRequest request) {
        if (request == null || request.userId() == null || request.userId().isBlank()) {
            return new PolicyValidationResponse("DENY", "Authenticated userId is required.", null);
        }

        if (!ALLOWED_ROLES.contains(request.role())) {
            return new PolicyValidationResponse("DENY", "Role is not permitted for forensic analysis.", null);
        }

        String mode = request.mode() == null ? "url" : request.mode().toLowerCase(Locale.ROOT);
        if (!ALLOWED_MODES.contains(mode)) {
            return new PolicyValidationResponse("DENY", "Unsupported analysis mode.", null);
        }

        if (sanitizer.containsMaliciousMarkup(request.claim()) || sanitizer.containsMaliciousMarkup(request.url())) {
            return new PolicyValidationResponse("DENY", "Malicious script payload detected and rejected.", null);
        }

        String cleanClaim = sanitizer.sanitizeText(request.claim(), 4000);
        String cleanUrl = sanitizer.sanitizeText(request.url(), 2048);
        String cleanFileName = sanitizer.sanitizeText(request.fileName(), 255);

        SsrfValidator.ValidationOutcome urlOutcome = ssrfValidator.validateUrl(cleanUrl);
        if (!urlOutcome.valid()) {
            return new PolicyValidationResponse("DENY", urlOutcome.reason(), null);
        }

        if (request.payloadBytes() > MAX_PAYLOAD_BYTES) {
            return new PolicyValidationResponse("DENY", "Uploaded media exceeds maximum allowed policy size.", null);
        }

        if (request.payloadBytes() > 0) {
            String mime = request.mimeType() == null ? "" : request.mimeType().toLowerCase(Locale.ROOT).trim();
            if (!mime.startsWith("image/") && !mime.startsWith("video/") && !mime.startsWith("audio/")) {
                return new PolicyValidationResponse("DENY", "Unsupported media MIME type.", null);
            }
        }

        if (cleanUrl.isBlank() && cleanClaim.isBlank() && cleanFileName.isBlank() && request.payloadBytes() <= 0) {
            return new PolicyValidationResponse("DENY", "Provide a valid URL, claim, or media file.", null);
        }

        String ticket = "sec-" + UUID.randomUUID();
        return new PolicyValidationResponse("ALLOW", "Security policy approved.", ticket);
    }
}
