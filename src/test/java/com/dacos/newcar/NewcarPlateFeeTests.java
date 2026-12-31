package com.dacos.newcar;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class NewcarPlateFeeTests {
    @Test
    void wb002ChargesUseRequestDateAndKeepPaidFees() {
        var car = new HashMap<String, Object>();
        Map<String, Object> row = Map.of("PAY_KD", "TNUM", "PAY_AMT", 11000, "PAY_ST", "N");
        for (String plate : List.of("7", "F", "FG", "2", "2G", "NOT")) {
            car.put("NUMPLATE_GB", plate);
            var result = NewcarWService.applyWB002Charges(car, List.of(row), Map.of(), "2027-01-01");
            var expected = BigDecimal.valueOf("NOT".equals(plate) ? 0 : 38400);
            assertEquals(expected, result.getFirst().get("PAY_AMT"));
            assertEquals(expected, result.getFirst().get("PRE_PAY_AMT"));
            assertEquals(expected, car.get("TOTAL_AMT"));
        }
        car.put("NUMPLATE_GB", "F");
        var old = NewcarWService.applyWB002Charges(car, List.of(row), Map.of(), "20261231");
        assertEquals(BigDecimal.valueOf(21400), old.getFirst().get("PAY_AMT"));
        Map<String, Object> paid = Map.of("PAY_KD", "TNUM", "PAY_AMT", 11000, "PAY_ST", "Y");
        assertEquals(paid, NewcarWService.applyWB002Charges(car, List.of(paid), Map.of(), "20270101").getFirst());
    }
}
