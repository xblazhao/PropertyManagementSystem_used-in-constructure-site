package com.cscec.wuye.service;

import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;

class BusinessRulesTest {
    @Test
    void derivesBusinessMonthFromPaymentDate() {
        assertEquals("2026-11", BusinessRules.month(Map.of("paymentDate", "2026-11-16")));
    }

    @Test
    void roundsMoneyToTwoDecimals() {
        assertEquals(12.35, BusinessRules.round(12.345));
    }
}
