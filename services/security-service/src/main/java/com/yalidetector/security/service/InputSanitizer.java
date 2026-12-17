package com.yalidetector.security.service;

import org.springframework.stereotype.Service;

import java.util.regex.Pattern;

@Service
public class InputSanitizer {

    private static final Pattern CONTROL_CHARS = Pattern.compile("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F]");
    private static final Pattern SCRIPT_TAGS = Pattern.compile("<script\\b[^>]*>[\\s\\S]*?</script>", Pattern.CASE_INSENSITIVE);

    public String sanitizeText(String value, int maxLength) {
        if (value == null) {
            return "";
        }
        String withoutControl = CONTROL_CHARS.matcher(value).replaceAll("");
        String withoutScripts = SCRIPT_TAGS.matcher(withoutControl).replaceAll("").trim();
        if (withoutScripts.length() > maxLength) {
            return withoutScripts.substring(0, maxLength);
        }
        return withoutScripts;
    }

    public boolean containsMaliciousMarkup(String value) {
        if (value == null || value.isBlank()) {
            return false;
        }
        return SCRIPT_TAGS.matcher(value).find();
    }
}
