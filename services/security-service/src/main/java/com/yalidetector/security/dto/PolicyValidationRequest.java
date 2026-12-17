package com.yalidetector.security.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record PolicyValidationRequest(
    @NotBlank String userId,
    @NotBlank String role,
    @NotBlank String mode,
    @Size(max = 2048) String url,
    @Size(max = 4000) String claim,
    @Size(max = 255) String fileName,
    @Size(max = 120) String mimeType,
    long payloadBytes,
    @Size(max = 120) String toolFocus
) {}
