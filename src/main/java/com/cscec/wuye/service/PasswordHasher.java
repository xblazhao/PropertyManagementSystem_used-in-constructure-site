package com.cscec.wuye.service;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;

final class PasswordHasher {
    private static final String PREFIX = "pbkdf2-sha256";
    private static final int ITERATIONS = 600_000;
    private static final int SALT_BYTES = 16;
    private static final int KEY_BITS = 256;
    private static final SecureRandom RANDOM = new SecureRandom();

    private PasswordHasher() {}

    static String hash(String password) {
        byte[] salt = new byte[SALT_BYTES];
        RANDOM.nextBytes(salt);
        Base64.Encoder encoder = Base64.getEncoder();
        return PREFIX + "$" + encoder.encodeToString(salt) + "$" + encoder.encodeToString(derive(password, salt));
    }

    static boolean matches(String password, String stored) {
        if (password == null || stored == null) return false;
        if (isLegacy(stored)) {
            try {
                byte[] digest = MessageDigest.getInstance("SHA-256").digest(password.getBytes(StandardCharsets.UTF_8));
                return MessageDigest.isEqual(HexFormat.of().parseHex(stored), digest);
            } catch (GeneralSecurityException e) {
                throw new IllegalStateException("系统无法验证旧版密码", e);
            }
        }
        String[] fields = stored.split("\\$", -1);
        if (fields.length != 3 || !PREFIX.equals(fields[0])) return false;
        try {
            Base64.Decoder decoder = Base64.getDecoder();
            byte[] salt = decoder.decode(fields[1]);
            byte[] hash = decoder.decode(fields[2]);
            return salt.length == SALT_BYTES && hash.length == KEY_BITS / Byte.SIZE
                    && MessageDigest.isEqual(hash, derive(password, salt));
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    static boolean isLegacy(String stored) {
        return stored.matches("[0-9a-fA-F]{64}");
    }

    private static byte[] derive(String password, byte[] salt) {
        PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, ITERATIONS, KEY_BITS);
        try {
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("系统无法生成密码摘要", e);
        } finally {
            spec.clearPassword();
        }
    }
}
