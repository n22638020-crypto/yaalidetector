package com.yalidetector.security.dto;

public record PolicyValidationResponse(
    String decision,
    String reason,
    String serviceTicket
) {}
