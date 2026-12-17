package com.yalidetector.security.controller;

import com.yalidetector.security.dto.PolicyValidationRequest;
import com.yalidetector.security.dto.PolicyValidationResponse;
import com.yalidetector.security.service.PolicyEnforcementService;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/internal/security")
public class SecurityPolicyController {

    private final PolicyEnforcementService policyEnforcementService;

    public SecurityPolicyController(PolicyEnforcementService policyEnforcementService) {
        this.policyEnforcementService = policyEnforcementService;
    }

    @GetMapping("/health")
    public ResponseEntity<Map<String, String>> health() {
        return ResponseEntity.ok(Map.of("status", "ok", "service", "yali-security-service"));
    }

    @PostMapping("/validate-request")
    public ResponseEntity<PolicyValidationResponse> validateRequest(
        @Valid @RequestBody PolicyValidationRequest request
    ) {
        PolicyValidationResponse response = policyEnforcementService.evaluate(request);
        if ("DENY".equals(response.decision())) {
            return ResponseEntity.badRequest().body(response);
        }
        return ResponseEntity.ok(response);
    }
}
