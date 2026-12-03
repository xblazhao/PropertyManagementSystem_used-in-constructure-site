package com.cscec.wuye.service;

import org.junit.jupiter.api.Test;

import java.util.LinkedHashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PaymentSettlementTest {
    @Test
    void insufficientOrderBalanceDoesNotDebitAccountOrSettlePayment() {
        Map<String, Object> payment = new LinkedHashMap<>(Map.of("projectId", "P001", "amount", 25));
        Map<String, Object> account = new LinkedHashMap<>(Map.of("projectId", "P001", "balance", 100));
        Map<String, Object> purchase = new LinkedHashMap<>(Map.of("projectId", "P001",
                "receiptStatus", "已收货", "actualAmount", 90, "paidAmount", 70));

        assertThrows(IllegalStateException.class, () -> BusinessRules.settlePayment(payment, account, purchase));

        assertEquals(100, account.get("balance"));
        assertEquals(70, purchase.get("paidAmount"));
        assertFalse(payment.containsKey("paidAt"));
        assertFalse(account.containsKey("lastTransactionAt"));
    }

    @Test
    void settlesAccountAndOrderAtCentPrecision() {
        Map<String, Object> payment = new LinkedHashMap<>(Map.of("projectId", "P001", "amount", 0.2));
        Map<String, Object> account = new LinkedHashMap<>(Map.of("projectId", "P001", "balance", 0.3));
        Map<String, Object> purchase = new LinkedHashMap<>(Map.of("projectId", "P001",
                "receiptStatus", "已收货", "actualAmount", 0.3, "paidAmount", 0.1));

        BusinessRules.settlePayment(payment, account, purchase);

        assertEquals(0.1, account.get("balance"));
        assertEquals(0.3, purchase.get("paidAmount"));
        assertTrue(payment.containsKey("paidAt"));
        assertEquals(payment.get("paidAt"), account.get("lastTransactionAt"));
    }
}
