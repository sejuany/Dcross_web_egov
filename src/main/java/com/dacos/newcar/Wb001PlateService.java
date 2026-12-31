package com.dacos.newcar;

import static com.dacos.newcar.NewcarWValidation.text;

import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.dacos.auth.dto.UserDto;
import com.dacos.common.BusinessException;
import com.dacos.common.CommonRepository;
import com.dacos.common.ServiceAccessGuard;
import com.dacos.common.ServiceAccessGuard.ServiceAction;

@Service
public class Wb001PlateService {
    private static final Logger log = LoggerFactory.getLogger(Wb001PlateService.class);
    private static final Set<String> BEFORE_REVIEW = Set.of("P_REQ", "PBEND", "PREND", "P_END");
    private final CommonRepository common;
    private final ServiceAccessGuard access;
    private final NewcarService newcar;
    private final TransactionTemplate transaction;

    public Wb001PlateService(CommonRepository common, ServiceAccessGuard access, NewcarService newcar,
            PlatformTransactionManager manager) {
        this.common = common;
        this.access = access;
        this.newcar = newcar;
        this.transaction = new TransactionTemplate(manager);
    }

    public Map<String, Object> process(Map<String, Object> request, UserDto user) {
        String id = text(request, "SERVICE_ID");
        String action = text(request, "action");
        if (!"WB001".equals(user.getCOMPANY_ID())) throw new BusinessException("한성자동차 전용입니다.", 403);
        Map<String, Object> service = access.requireAccess(user, id, ServiceAction.CHANGE_STATUS);
        if (!"WB001".equals(text(service, "COMPANY_ID"))) throw new BusinessException("접수 건을 확인해 주세요.", 403);
        Map<String, Object> result = transaction.execute(status -> handle(id, action, request, user));
        // 번호 확정 커밋 후 기존 당일 심사요청을 재사용한다. 실패 시 당일 스케줄이 재시도한다.
        if ("SELECT".equals(action) && Boolean.TRUE.equals(result.get("submitted"))) {
            try {
                newcar.requestHanseongRegistrationToday(id, user.getLOGIN_ID());
            } catch (RuntimeException failure) {
                log.error("[한성 SP 번호확정] 당일 심사요청 실패 - serviceId={}", id, failure);
            }
        }
        return result;
    }

    static List<String> history(String saved) {
        return Arrays.stream(saved.split(",")).map(String::trim).filter(no -> !no.isEmpty()).toList();
    }

    static boolean customerFinished(Map<String, Object> row, int size) {
        return !text(row, "NUMPLATE_MSG_TOKEN").isEmpty() && size >= 20
                && row.get("LOOKUPS") instanceof Number count && count.intValue() >= 2
                && "Y".equals(text(row, "EXPIRED"));
    }

    private Map<String, Object> handle(String id, String action, Map<String, Object> request, UserDto user) {
        String prefix = "SP" + id + "_";
        String token = text(request, "popup");
        if ("OPEN".equals(action)) {
            token = (prefix + UUID.randomUUID().toString().replace("-", "")).substring(0, 32);
        } else if (token.length() != 32 || !token.startsWith(prefix)) {
            throw new BusinessException("번호선택 창을 다시 열어 주세요.", 409);
        }
        if ("CLOSE".equals(action)) {
            common.update(Map.of("TOKEN", token), "releaseWb001Popup");
            return Map.of();
        }

        Map<String, Object> key = Map.of("SERVICE_ID", id);
        Map<String, Object> service = common.select(key, "selectWNewcarServiceForUpdate");
        if (service == null) throw new BusinessException("접수 건을 확인해 주세요.", 404);
        Map<String, Object> row = common.select(key, "lockWb001PlateRequest");
        if (row == null || !text(row, "REQ_CAR_NO").isEmpty()) {
            throw new BusinessException("선택한 차량번호가 있는지 확인하고 다시 조회해 주세요.", 409);
        }
        List<String> saved = history(text(row, "NUMPLATE_SELECT_LIST"));
        boolean submitted = BEFORE_REVIEW.contains(text(row, "PROC_ST"));
        boolean linked = !text(row, "NUMPLATE_MSG_TOKEN").isEmpty();
        if (!submitted) NewcarWService.checkEditable(row);
        String judge = text(row, "JUDGE_ST");
        if ((submitted && !judge.isEmpty() && !BEFORE_REVIEW.contains(judge))
                || ((submitted || linked) && !customerFinished(row, saved.size()))) {
            throw new BusinessException("고객이 두 번 조회하고 마지막 선택시간 5분이 지나야 합니다.", 409);
        }

        String kind = text(row, "NUM_KIND");
        if (kind.isEmpty() || (NumplateSelectionService.isPremiumCorporateNumplateTarget(row)
                && !Set.of("FG", "2G").contains(kind))) {
            throw new BusinessException("차량에 맞는 번호판 종류를 먼저 저장해 주세요.", 400);
        }
        String assign = common.select(service, "selectNumplateBranchAssignCode");
        if (assign == null || assign.isBlank()) throw new BusinessException("지점의 번호판 배정코드를 확인해 주세요.", 400);
        row.put("ASSIGN_CD", assign.trim());
        row.put("TOKEN", token);
        List<String> numbers = saved.stream().distinct().toList();
        if ("OPEN".equals(action) || "NEXT".equals(action)) {
            if (linked) common.update(key, "releasePreviousNumplateMessage");
            // 새 창이 동일 접수의 이전 창을 대체한다. 닫기와 확정은 해당 창의 점유만 해제한다.
            common.update(Map.of("PREFIX", prefix), "releaseWb001Popup");
            boolean draw = !linked && (saved.isEmpty() || ("NEXT".equals(action) && saved.size() == 10));
            if (draw) numbers = draw(row, saved);
            row.put("NUM_LIST", numbers);
            int held = common.update(row, "holdWb001Popup");
            if (draw && held != 10) throw new BusinessException("번호판이 변경됐습니다. 다시 조회해 주세요.", 409);
            return Map.of("popup", token, "rows", statuses(row, numbers),
                    "canDraw", !linked && numbers.size() == 10 && (saved.isEmpty() || !draw), "direct", !linked);
        }
        if (numbers.isEmpty()) throw new BusinessException("먼저 번호를 조회해 주세요.", 409);
        row.put("NUM_LIST", numbers);
        List<Map<String, Object>> rows = statuses(row, numbers);
        List<String> available = rows.stream().filter(item -> Boolean.TRUE.equals(item.get("available")))
                .map(item -> text(item, "number")).toList();
        if ("SMS".equals(action)) {
            if (available.isEmpty()) throw new BusinessException("전송할 수 있는 번호가 없습니다. 다시 조회해 주세요.", 409);
            Map<String, Object> sms = Map.of("SERVICE_ID", id, "PAY_HP_NO", text(request, "phone"),
                    "MSG_TYPE", "3", "TEXT", "선택 가능한 차량번호 : " + String.join(",", available));
            if (newcar.sendNumplateSms(sms, user) != 1) throw new BusinessException("번호 목록 발송에 실패했습니다.", 409);
            return Map.of("sent", available.size(), "available", available);
        }
        String number = text(request, "number");
        if (!"SELECT".equals(action) || !available.contains(number)) {
            throw new BusinessException("선택할 수 없는 번호입니다. 다시 조회해 주세요.", 409);
        }
        row.put("LOGIN_ID", user.getLOGIN_ID());
        row.put("CAR_NO", number);
        row.put("REQ_CAR_NO", number);
        row.put("SELECT_SERVICE_ID", id + "_S");
        if (common.update(row, "confirmWb001Popup") != 1
                || common.update(row, "updateSelectedNumplateInstaller") != 1
                || common.update(row, "updateReqCarNo") != 1) {
            throw new BusinessException("번호판과 탈부착 담당자 정보를 확인해 주세요.", 409);
        }
        common.update(row, "releaseWb001Popup");
        common.update(row, "clearNumplateMessageDetach");
        return Map.of("number", number, "submitted", submitted);
    }

    private List<String> draw(Map<String, Object> row, List<String> saved) {
        String carKind = text(row, "CAR_KD").isEmpty() ? "70"
                : NumplateSelectionService.resolveHanseongNumplateCarKind(row.get("CAR_KD"));
        row.put("CAR_KD", carKind);
        row.put("LIMIT", 10);
        row.put("CONDITION", "NOT");
        row.put("WANT_CAR_NO", "");
        row.put("NUM_LIST", saved);
        for (int i = 0; i <= 9; i++) {
            String digit = String.valueOf(i);
            row.put("LAST_COUNT_" + digit, saved.stream().filter(no -> no.endsWith(digit)).count());
        }
        List<String> batch = common.selectList(row, "selectAvailableNumplateList");
        if (batch.size() != 10 || batch.stream().distinct().count() != 10 || batch.stream().anyMatch(saved::contains)) {
            throw new BusinessException("새 번호 10개를 확보할 수 없습니다. 조회 기회는 유지됩니다.", 409);
        }
        row.put("HISTORY", (saved.isEmpty() ? "" : String.join(",", saved) + ",") + String.join(",", batch));
        if (common.update(row, "saveWb001PlateHistory") != 1) throw new BusinessException("번호 조회 이력을 저장하지 못했습니다.", 409);
        return batch;
    }

    private List<Map<String, Object>> statuses(Map<String, Object> row, List<String> numbers) {
        List<Map<String, Object>> inventory = common.selectList(row, "readWb001Popup");
        Map<String, String> states = new HashMap<>();
        for (Map<String, Object> item : inventory) {
            states.merge(text(item, "CAR_NO"), text(item, "STATUS"), (a, b) -> "상태 확인 필요");
        }
        return numbers.stream().map(no -> {
            String state = states.getOrDefault(no, "선택 불가");
            return Map.<String, Object>of("number", no, "status", state, "available", "선택 가능".equals(state));
        }).toList();
    }
}
