package com.cscec.wuye.service;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PasswordHasherTest {
    @Test
    void generatesDistinctSaltsAndVerifiesPasswords() {
        String password = "示例密码-for-unit-test";
        String firstHash = PasswordHasher.hash(password);
        String secondHash = PasswordHasher.hash(password);

        assertNotEquals(firstHash, secondHash);
        assertTrue(PasswordHasher.matches(password, firstHash));
        assertTrue(PasswordHasher.matches(password, secondHash));
        assertFalse(PasswordHasher.matches("another-password", firstHash));
        assertFalse(PasswordHasher.isLegacy(firstHash));
    }

    @Test
    void verifiesLegacyHashesAndRejectsInvalidDigests() throws Exception {
        String password = "legacy-test-password";
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(password.getBytes(StandardCharsets.UTF_8));
        String legacy = HexFormat.of().formatHex(bytes);

        assertTrue(PasswordHasher.isLegacy(legacy));
        assertTrue(PasswordHasher.matches(password, legacy));
        assertFalse(PasswordHasher.matches("another-password", legacy));
        assertFalse(PasswordHasher.matches(password, "pbkdf2-sha256$invalid$invalid"));
    }
}
