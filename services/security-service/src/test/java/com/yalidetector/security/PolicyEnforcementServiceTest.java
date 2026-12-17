package com.yalidetector.security;

import com.yalidetector.security.dto.PolicyValidationRequest;
import com.yalidetector.security.dto.PolicyValidationResponse;
import com.yalidetector.security.service.InputSanitizer;
import com.yalidetector.security.service.PolicyEnforcementService;
import com.yalidetector.security.service.SsrfValidator;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

class PolicyEnforcementServiceTest {

    private final PolicyEnforcementService service =
        new PolicyEnforcementService(new InputSanitizer(), new SsrfValidator());

    @Test
    void deniesPrivateMetadataSsrfTarget() {
        PolicyValidationRequest req = new PolicyValidationRequest(
            "user-1",
            "USER",
            "url",
            "http://169.254.169.254/latest/meta-data/",
            "",
            "",
            "",
            0,
            "Media Verification"
        );
        PolicyValidationResponse res = service.evaluate(req);
        assertEquals("DENY", res.decision());
    }

    @Test
    void approvesSafeHttpsUrlForAuthenticatedUser() {
        PolicyValidationRequest req = new PolicyValidationRequest(
            "user-1",
            "ANALYST",
            "url",
            "https://example.org/news/statement",
            "",
            "",
            "",
            0,
            "Source Verification"
        );
        PolicyValidationResponse res = service.evaluate(req);
        assertEquals("ALLOW", res.decision());
        assertNotNull(res.serviceTicket());
    }
}
