package com.dacos.newcar;

import static com.dacos.newcar.NewcarWValidation.*;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

import com.dacos.attach.AttachService;
import com.dacos.auth.dto.UserDto;
import com.dacos.common.BusinessException;
import com.dacos.common.CommonRepository;
import com.dacos.common.ServiceAccessGuard;
import com.dacos.common.ServiceAccessGuard.ServiceAction;


/** 딜러 화면에서 숨긴 값과 조회 전용 값을 서버 원본과 병합한 뒤 기존 저장 프로세스를 사용한다. */
@Service
public class NewcarWService {
    private static final Set<String> EDITABLE_STATES = Set.of("INPUT", "SAV", "C_REQ", "C_SAV", "I_REQ", "I_SAV", "W_REQ", "RET", "DEL");
    private static final Set<String> SUBMITTED_CERTIFICATE_STATES = Set.of("P_REQ", "PREND", "P_END");
    private static final Set<String> SUBMITTED_EDIT_STATES = Set.of("P_REQ", "PBEND", "PREND", "P_END", "S_WAIT", "REQ", "S_REQ");
    private static final Set<String> REFUND_FIELDS = Set.of("RT_BANK_CD", "RETURN_NO", "RETURN_NM");
    private static final Set<String> SUBMITTED_TAX_FIELDS = Set.of("GUBUN", "REG_NO", "NAME", "COMPANY_NM", "PHONE_NO",
            "ADDR", "ADDR_DT", "POST_NO", "BUSINESS_TYPE", "INDUSTRY_TYPE", "MAIL1", "MAIL2");
    private static final String[] CAR_FIELDS = {"TASK_CD", "CARID_NO", "REGIST_DATE", "NUMPLATE_GB", "REG_GB", "REG_NO", "BIZ_NO", "OWNER_NM",
        "RATIO_NO", "MPHONE_NO", "TEL_NO", "ADDRESS", "ADDRESS_DT", "POST_NO", "BUBJUNG_CD", "ADDR_INFO", "BASE_ADDRESS", "BASE_ADDRESS_DT",
        "BASE_POST_NO", "BASE_BUBJUNG_CD", "ADDR_INFO2", "RT_ACC_NO", "RT_ACC_NM", "BASE_BRANCH_ID", "BUY_AMT", "NTAX_TRGET_CD",
        "NTAX_TRGET_GR_CD", "NTAX_WHO", "CARD_YN", "BOND_DC", "PAY_NM", "PAY_HP_NO", "RT_BANK_CD", "RETURN_NO", "RETURN_NM",
        "CARP_ADDRESS", "CARP_ADDRESS_DT", "CARP_POST_NO", "CARP_MAIL", "MEMO_TX", "REQ_CAR_NO"};
    private static final String[] OWNER_FIELDS = {"DEBTOR_GB", "DEBTOR_NM", "DEBTOR_REG_NO", "DEBTOR_BIZ_NO", "DEBTOR_RATIO", "DEBTOR_TEL_NO",
        "DEBTOR_MPHONE_NO", "DEBTOR_ADDR", "DEBTOR_ADDR_DT", "DEBTOR_ROAD_CD"};
    private static final String[] TAX_FIELDS = {"GUBUN", "ETC1", "REG_NO", "NAME", "COMPANY_NM", "PHONE_NO", "ADDR", "ADDR_DT", "POST_NO",
        "BUSINESS_TYPE", "INDUSTRY_TYPE", "MAIL1", "MAIL2"};
    private static final Set<String> PAYMENT_KINDS = Set.of("ACQ", "BFEE", "BOND", "FEE", "INJI", "SPARE", "STAMP", "TNUM", "UNUM", "UREG");
    private static final Set<String> WB001_PLATE_TYPES = Set.of("F", "7", "FG");
    private static final BigDecimal WB001_PLATE_FEE = BigDecimal.valueOf(38400);
    // WB001 예상금액 확인에는 세율 기준이 달라지는 리스구분(PROC_CD)도 포함한다.
    private static final String[] ESTIMATE_INPUTS = {"TASK_CD", "PROC_CD", "CARID_NO", "CAR_NM", "BASE_ADDRESS", "BUY_AMT", "NTAX_TRGET_CD",
        "NTAX_TRGET_GR_CD", "NTAX_WHO", "BOND_DC", "CARD_YN", "NUMPLATE_GB", "ECO_YN", "FOM_NM", "MADE_YY", "GETIN_NO", "NST_SPEC_KEY"};
    private static final List<String> SPEC_FIELDS = List.of("FM_NM", "CAR_NM", "MADE_YY", "SPMNNO", "COLOR_GB", "LOW_POLLUTION_YN",
            "FOM_NM", "FUEL_CD", "CAR_CC", "CAR_KD", "CAR_KD_CD", "CAR_CD", "GETIN_NO", "CAR_US_KD", "MULTI_PURPOSE_YN",
            "CARLENGTH", "CARWIDTH", "CARHEIGHT", "CARPAYLOAD", "CARWEIGHT");
    private final NewcarService legacy;
    private final NewcarPdfExtractService pdf;
    private final ServiceAccessGuard access;
    private final CommonRepository common;
    private final AttachService attach;
    private final TransactionTemplate transaction;
    

    public NewcarWService(NewcarService legacy, NewcarPdfExtractService pdf, ServiceAccessGuard access,
            CommonRepository common, AttachService attach, PlatformTransactionManager manager) {
        this.legacy = legacy; this.pdf = pdf; this.access = access; this.common = common; this.attach = attach;
        this.transaction = new TransactionTemplate(manager);
    }

    public String getLowPollutionKind(String nst, UserDto user) {
        if (user == null || !"WB001".equals(user.getCOMPANY_ID())) {
            throw new BusinessException("WB001 담당자만 사용할 수 있습니다.", 403);
        }
        if (!nst.matches("[0-9]{6}")) fail("NST는 숫자 6자리로 입력해 주세요.");
        return common.select(Map.of("NST", nst), "selectWb001LowPollutionKind");
    }

    public Map<String, Object> getNstSpec(String nst, UserDto user) {
        String kind = getLowPollutionKind(nst, user);
        List<Map<String, Object>> candidates = findNstSpecCandidates(nst);
        Map<String, Object> result = new HashMap<>();
        result.put("SPEC_AMBIGUOUS", candidates.size() > 1);
        if (candidates.size() > 1) {
            result.put("SPEC_OPTIONS", candidates.stream().map(row -> {
                Map<String, Object> option = new HashMap<>();
                for (String field : SPEC_FIELDS) option.put(field, row.get(field));
                option.put("NST_SPEC_KEY", specKey(row));
                return option;
            }).toList());
        } else if (!candidates.isEmpty()) {
            result.put("CAR_NM", candidates.getFirst().get("CAR_NM"));
            result.put("FUEL_CD", candidates.getFirst().get("FUEL_CD"));
        }
        result.put("LOW_POLLUTION_KD", kind);
        return result;
    }

    public Map<String, Object> getEstimateNstSpec(String nst, String specKey, UserDto user) {
        if (!"WB001".equals(user.getCOMPANY_ID())) throw new BusinessException("WB001 담당자만 사용할 수 있습니다.", 403);
        return resolveNstSpec(findNstSpecCandidates(nst), specKey);
    }

    // 조회 순서가 바뀌어도 같은 제원을 식별하고, 제원이 변경되면 재선택하도록 한다.
    static String specKey(Map<String, Object> row) {
        String data = String.join("\u001f", SPEC_FIELDS.stream().map(key -> text(row, key)).toList());
        return UUID.nameUUIDFromBytes(data.getBytes(StandardCharsets.UTF_8)).toString();
    }

    private List<Map<String, Object>> findNstSpecCandidates(String nst) {
        if (!nst.matches("[0-9]{6}")) fail("NST는 숫자 6자리로 입력해 주세요.");
        List<Map<String, Object>> candidates = common.selectList(Map.of("NST", nst), "selectWb001NstSpecCandidates");
        Set<String> seen = new HashSet<>();
        return candidates.stream().filter(row -> seen.add(specKey(row))).toList();
    }

    static Map<String, Object> resolveNstSpec(List<Map<String, Object>> candidates, String key) {
        if (candidates.isEmpty()) throw new BusinessException("NST에 해당하는 차량제원이 없습니다.", 404);
        if (key.isEmpty() && candidates.size() == 1) return candidates.getFirst();
        return candidates.stream().filter(row -> specKey(row).equals(key)).findFirst()
                .orElseThrow(() -> new BusinessException("NST 차량제원을 다시 선택해 주세요.", 409));
    }

    static void appendNstMemo(Map<String, Object> car, Map<String, Object> spec) {
        String memo = car.get("MEMO_TX") instanceof String existing ? existing : "";
        String prefix = "[NST 선택] ";
        List<String> parts = new ArrayList<>(List.of(text(spec, "FM_NM"), text(spec, "CAR_NM")));
        for (String field : List.of("MADE_YY", "GETIN_NO", "CAR_CC", "FUEL_CD", "FOM_NM", "SPMNNO", "CAR_KD",
                "CARLENGTH", "CARWIDTH", "CARHEIGHT", "CARWEIGHT", "CARPAYLOAD", "MULTI_PURPOSE_YN",
                "CAR_KD_CD", "CAR_CD", "CAR_US_KD", "COLOR_GB", "LOW_POLLUTION_YN")) {
            String value = text(spec, field);
            if (value.isEmpty()) continue;
            parts.add(switch (field) {
                case "MADE_YY" -> value + "년식";
                case "GETIN_NO" -> value + "인승";
                case "CAR_CC" -> value + "cc";
                case "FUEL_CD" -> "연료 " + value;
                case "FOM_NM" -> "원동기 " + value;
                case "SPMNNO" -> "형식승인 " + value;
                case "CARLENGTH" -> "길이 " + value;
                case "CARWIDTH" -> "너비 " + value;
                case "CARHEIGHT" -> "높이 " + value;
                case "CARWEIGHT" -> "중량 " + value;
                case "CARPAYLOAD" -> "적재량 " + value;
                case "MULTI_PURPOSE_YN" -> "다목적 " + value;
                case "CAR_KD_CD" -> "차종코드 " + value;
                case "CAR_CD" -> "차량코드 " + value;
                case "CAR_US_KD" -> "용도 " + value;
                case "COLOR_GB" -> "COLOR_GB " + value;
                case "LOW_POLLUTION_YN" -> "저공해 " + value;
                default -> value;
            });
        }
        String detail = String.join(" / ", parts);
        String last = memo.lines().filter(line -> line.startsWith(prefix)).reduce((a, b) -> b).orElse("");
        if (last.equals(prefix + detail)) return;
        String updated = (memo.isBlank() ? "" : memo + "\n") + prefix + detail;
        car.put("MEMO_TX", updated);
    }

    public Map<String, Object> process(Map<String, Object> request, String action, MultipartFile file, UserDto user) {
        requireCompany(user);
        if (!Set.of("SAVE", "REQUEST", "DELETE", "CERTIFICATE", "SAVE_SUBMITTED").contains(action)) fail("처리 구분이 올바르지 않습니다.");
        if ("SAVE_SUBMITTED".equals(action)) {
            if (!"WB001".equals(user.getCOMPANY_ID())) throw new BusinessException("한성자동차 담당자만 사용할 수 있습니다.", 403);
            if (file != null && !file.isEmpty()) fail("신청 후 정보 저장에는 제작증을 올릴 수 없습니다.");
            return transaction.execute(status -> saveSubmittedDetails(request, user));
        }
        if ("CERTIFICATE".equals(action) && !"WB001".equals(user.getCOMPANY_ID())) {
            throw new BusinessException("한성자동차 담당자만 사용할 수 있습니다.", 403);
        }
        Map<String, Object> certificateValues = null;
        if (request.containsKey("dsManualCertificate") && (file == null || file.isEmpty())) fail("제작증 파일을 선택해 주세요.");
        if (file != null && !file.isEmpty()) {
            if ("DELETE".equals(action)) fail("삭제 요청에는 제작증을 올릴 수 없습니다.");
            if ("WB001".equals(user.getCOMPANY_ID()) && !"CERTIFICATE".equals(action)
                    && text(map(request, "dsService"), "SERVICE_ID").isEmpty()) {
                validatePurchaseType(map(request, "dsNewCar"));
            }
            if (file.getSize() > 10 * 1024 * 1024) fail("제작증 PDF는 10MB 이내로 올려 주세요.");
            // OCR 대기 중 DB 행 잠금을 유지하지 않는다. 권한·상태·차대번호 비교는 기존 트랜잭션에서 수행한다.
            try {
                certificateValues = pdf.extractProductionCertificate(file);
                if (request.containsKey("dsManualCertificate")) fail("제작증이 인식되었습니다. 다시 업로드하여 추출값을 확인해 주세요.");
            } catch (NewcarOcrService.UnreadableCertificate e) {
                // 원본을 다시 읽어도 실패한 한성 건만 수기 입력을 허용한다. OCR과 동일한 필드 검증을 거친다.
                if (!"WB001".equals(user.getCOMPANY_ID()) || !request.containsKey("dsManualCertificate")) throw e;
                certificateValues = NewcarOcrService.normalize(map(request, "dsManualCertificate"));
            } catch (IOException e) { throw new BusinessException("제작증 파일을 처리하지 못했습니다.", 400); }
        }
        Map<String, Object> extracted = certificateValues;
        if ("CERTIFICATE".equals(action)) {
            if (extracted == null) fail("제작증 파일을 선택해 주세요.");
            String id = text(map(request, "dsService"), "SERVICE_ID");
            Map<String, Object> confirmed = map(request, "dsCertificateConfirmed");
            boolean registrationToday = Boolean.TRUE.equals(
                    transaction.execute(status -> saveSubmittedCertificate(id, user, extracted, confirmed)));
            // 제작증과 상태를 먼저 커밋한다. 입금 전(P_REQ) 건은 당일이어도 기존 상태를 유지한다.
            if (registrationToday) legacy.requestHanseongRegistrationToday(id, user.getLOGIN_ID());
            return Map.of("success", true, "data", Map.of("SERVICE_ID", id, "RESULT_CD", "0"));
        }
        if ("WB002".equals(user.getCOMPANY_ID())) {
            return transaction.execute(status -> saveWB002(request, action, file, user, extracted));
        }
        return transaction.execute(status -> save(request, action, file, user, extracted));
    }

    private Map<String, Object> saveSubmittedDetails(Map<String, Object> request, UserDto user) {
        if (!Set.of("SERVICE_ID", "CARP_MAIL", "refund", "dsTaxReceipt").containsAll(request.keySet())
                || !(request.get("SERVICE_ID") instanceof String id) || id.isBlank() || request.size() < 2) {
            throw new BusinessException("신청 후 수정할 수 있는 항목만 보내 주세요.", 400);
        }
        Map<String, Object> refund = submittedFields(request, "refund", REFUND_FIELDS);
        Map<String, Object> tax = submittedFields(request, "dsTaxReceipt", SUBMITTED_TAX_FIELDS);
        if (request.containsKey("CARP_MAIL") && !(request.get("CARP_MAIL") instanceof String)) fail("등록증 이메일을 확인해 주세요.");
        access.requireAccess(user, id, ServiceAction.UPDATE_SERVICE);
        Map<String, Object> params = new HashMap<>(Map.of("SERVICE_ID", id, "UPD_USER", user.getLOGIN_ID()));
        // 입금 처리 및 신청 후 제작증 저장과 같은 순서로 차량 행, 서비스 행을 잠근다.
        Map<String, Object> car = common.select(params, "selectWb001SubmittedDetailsForUpdate");
        Map<String, Object> locked = common.select(params, "selectWNewcarServiceForUpdate");
        if (car == null || locked == null || !"WB001".equals(text(locked, "COMPANY_ID"))) {
            throw new BusinessException("접근할 수 없는 신청건입니다.", 403);
        }
        String proc = text(locked, "PROC_ST");
        String judge = text(locked, "JUDGE_ST");
        if (!SUBMITTED_EDIT_STATES.contains(proc) || (!judge.isEmpty() && !SUBMITTED_EDIT_STATES.contains(judge))) {
            throw new BusinessException("처리상태가 변경되어 해당 항목을 저장할 수 없습니다. 새로고침 후 확인해 주세요.", 409);
        }
        if (request.containsKey("CARP_MAIL")) {
            if (!"Y".equals(text(car, "CARP_MAIL_YN"))) fail("등록증 이메일을 사용하는 지점만 수정할 수 있습니다.");
            String mail = text(request, "CARP_MAIL");
            validateRegistrationMail(mail, true);
            params.put("CARP_MAIL", mail);
        }
        if (!refund.isEmpty()) {
            if (!refund.keySet().equals(REFUND_FIELDS) || !text(refund, "RETURN_NO").matches("[0-9]+")
                    || text(refund, "RT_BANK_CD").isEmpty() || text(refund, "RETURN_NM").isEmpty()) {
                fail("환급은행·계좌번호·예금주를 확인해 주세요.");
            }
            params.putAll(refund);
        }
        if (!tax.isEmpty()) {
            Map<String, Object> saved = common.select(params, "getTrTaxReceipt");
            Map<String, Object> receipt = new HashMap<>(saved == null ? Map.of() : saved);
            receipt.putAll(tax);
            for (String key : List.of("REG_NO", "PHONE_NO")) receipt.put(key, text(receipt, key).replaceAll("\\D", ""));
            clearCashTaxFields(receipt);
            validateTaxReceipt(receipt);
            legacy.replaceTaxReceipt(id, receipt);
        }
        if ((params.containsKey("CARP_MAIL") || !refund.isEmpty()) && common.update(params, "updateWb001SubmittedDetails") != 1) {
            throw new BusinessException("신청 후 변경 정보를 저장하지 못했습니다.", 409);
        }
        return Map.of("success", true, "data", Map.of("SERVICE_ID", id, "RESULT_CD", "0"));
    }

    private static Map<String, Object> submittedFields(Map<String, Object> request, String name, Set<String> allowed) {
        if (!request.containsKey(name)) return Map.of();
        Map<String, Object> fields = map(request, name);
        if (fields.isEmpty() || !allowed.containsAll(fields.keySet())
                || fields.values().stream().anyMatch(value -> !(value instanceof String))) {
            fail("신청 후 수정할 수 있는 항목만 보내 주세요.");
        }
        Map<String, Object> normalized = new HashMap<>();
        fields.keySet().forEach(key -> normalized.put(key, text(fields, key)));
        return normalized;
    }

    private static void clearCashTaxFields(Map<String, Object> tax) {
        if ("CASH".equals(text(tax, "GUBUN"))) {
            for (String key : List.of("NAME", "COMPANY_NM", "ADDR", "ADDR_DT", "POST_NO", "BUSINESS_TYPE", "INDUSTRY_TYPE", "MAIL1", "MAIL2")) tax.put(key, "");
        }
    }

    private boolean saveSubmittedCertificate(String id, UserDto user, Map<String, Object> certificate,
            Map<String, Object> confirmed) {
        access.requireAccess(user, id, ServiceAction.UPDATE_SERVICE);
        // 입금 패키지와 동일하게 차량 행을 먼저 잠근 뒤 최신 처리상태를 확인한다.
        Map<String, Object> params = new HashMap<>(Map.of("SERVICE_ID", id, "UPD_USER", user.getLOGIN_ID()));
        Map<String, Object> car = common.select(params, "selectWb001CertificateCarForUpdate");
        Map<String, Object> locked = common.select(params, "selectWNewcarServiceForUpdate");
        if (locked == null || !"WB001".equals(text(locked, "COMPANY_ID"))) {
            throw new BusinessException("접근할 수 없는 신청건입니다.", 403);
        }
        String procSt = text(locked, "PROC_ST");
        if (!SUBMITTED_CERTIFICATE_STATES.contains(procSt)) {
            throw new BusinessException("현재 처리상태에서는 제작증을 반영할 수 없습니다.", 409);
        }
        String vin = text(certificate, "carIdNo").toUpperCase(java.util.Locale.ROOT);
        if (car == null || !vin.matches("[A-Z0-9]{17}") || !vin.equals(text(car, "CARID_NO"))) {
            fail("저장된 신청과 제작증의 차대번호가 다릅니다.");
        }
        validatePurchaseType(car);
        List<Map<String, Object>> owners = rows(certificate.get("owners"));
        if (owners.size() > 3) fail("소유자가 3명을 초과하는 제작증은 담당자에게 확인해 주세요.");
        Map<String, Object> owner = owners.isEmpty() ? Map.of() : owners.get(0);
        putNonBlank(params, "CAR_NM", certificate.get("carName"));
        putNonBlank(params, "MADE_DT", certificate.get("manufactureDate"));
        String ownerName = text(owner, "name").isEmpty() ? text(certificate, "ownerName") : text(owner, "name");
        putConfirmedCertificateField(params, car, confirmed, "OWNER_NM", ownerName);
        String regNo = text(owner, "regNo").isEmpty() ? text(certificate, "ownerRegNo") : text(owner, "regNo");
        putConfirmedCertificateField(params, car, confirmed, "REG_NO", regNo.replaceAll("[^0-9]", ""));
        if (!("LEASE".equals(text(car, "TASK_CD")) && "I".equals(text(car, "PROC_CD")))) {
            putNonBlank(params, "ADDRESS", text(owner, "address").isEmpty() ? certificate.get("ownerAddress") : owner.get("address"));
            putNonBlank(params, "ADDRESS_DT", owner.get("addressDetail"));
            putNonBlank(params, "POST_NO", owner.get("postNo"));
        }
        params.put("ADDRESS_CHANGED", params.containsKey("ADDRESS") && !text(params, "ADDRESS").equals(text(car, "ADDRESS")));
        // 신청 이후에는 제작증 정보만 갱신하며 계좌와 결제정보는 기존 값을 사용한다.
        if (common.update(params, "updateWb001SubmittedCertificate") != 1
                || ("PREND".equals(procSt) && common.update(params, "promoteWb001CertificateReady") != 1)) {
            throw new BusinessException("제작증 정보를 저장하지 못했습니다.", 409);
        }
        return !"P_REQ".equals(procSt) && "Y".equals(text(car, "REGISTRATION_TODAY"));
    }

    // 빈 값은 채우고, 기존 값을 바꿀 때는 화면에서 확인한 값과 서버 검증값이 일치해야 한다.
    private static void putConfirmedCertificateField(Map<String, Object> params, Map<String, Object> car,
            Map<String, Object> confirmed, String field, String extracted) {
        String current = text(car, field);
        if ("REG_NO".equals(field)) current = current.replaceAll("[^0-9]", "");
        if (extracted.isEmpty() || extracted.equals(current)) return;
        if (current.isEmpty() || extracted.equals(text(confirmed, field))) params.put(field, extracted);
    }

    private Map<String, Object> save(Map<String, Object> request, String action, MultipartFile file, UserDto user, Map<String, Object> certificateValues) {
        String id = text(map(request, "dsService"), "SERVICE_ID");
        Map<String, Object> original;
        if (id.isEmpty()) {
            if ("DELETE".equals(action)) fail("삭제할 접수번호가 없습니다.");
            ServiceAccessGuard.listAccessScopeFor(user);
            original = legacy.initNewCar(user);
        } else {
            access.requireAccess(user, id, "SAVE".equals(action) ? ServiceAction.UPDATE_SERVICE : ServiceAction.CHANGE_STATUS);
            Map<String, Object> locked = common.select(Map.of("SERVICE_ID", id), "selectWNewcarServiceForUpdate");
            if (locked == null || !"WB001".equals(text(locked, "COMPANY_ID"))) throw new BusinessException("접근할 수 없는 신청건입니다.", 403);
            checkEditable(locked);
            original = legacy.getNewCarDetail(user, id);
        }
        Map<String, Object> service = merge(map(original, "dsService"), map(request, "dsService"), "LINK_ID");
        service.put("SERVICE_ID", id);
        service.put("WORK_CD", "010");
        Map<String, Object> car = new HashMap<>(map(original, "dsNewCar"));
        if (id.isEmpty()) {
            Map<String, Object> defaults = Map.ofEntries(Map.entry("PROC_CD", "I"), Map.entry("TASK_CD", "NORML"), Map.entry("REG_GB", "B"),
                Map.entry("RATIO_NO", "100"), Map.entry("CAR_US", "2"), Map.entry("IMSINUM_YN", "N"), Map.entry("PAY_GB", "B"),
                Map.entry("PAY_ME", "B"), Map.entry("PAY_ST", "N"), Map.entry("CARD_YN", "N"), Map.entry("BOND_YN", "N"),
                Map.entry("STAMP_GB", "TOTAL"), Map.entry("NTAX_TRGET_GR_CD", "0"), Map.entry("NTAX_APPLC_CD", "0"), Map.entry("NTAX_WHO", "REPRE"));
            defaults.forEach(car::putIfAbsent);
        }
        Map<String, Object> suppliedCar = map(request, "dsNewCar");
        car = merge(car, suppliedCar, CAR_FIELDS);
        boolean saveLowPollutionKind = false;
        if (!"DELETE".equals(action)) {
            // 한성 구입 조건의 기존 TASK_CD/PROC_CD 조합만 반영한다. WB002 공통 허용 필드는 변경하지 않는다.
            car = merge(car, suppliedCar, "PROC_CD");
            validatePurchaseType(car);
            // 기존 신청의 NST는 편집하기 전까지 유지한다. 편집한 값은 6자리 또는 빈칸만 받는다.
            Object nst = suppliedCar.get("FOM_NM");
            if (nst instanceof String value) {
                String savedNst = text(car, "FOM_NM");
                if (value.matches("[0-9]{6}")) {
                    car.put("FOM_NM", value);
                    // 화면에서 표시한 종류를 신뢰하지 않고 저장 시 현재 NST로 다시 조회한다.
                    car.put("LOW_POLLUTION_KD", getLowPollutionKind(value, user));
                    saveLowPollutionKind = true;
                } else if (!value.equals(savedNst)) {
                    if (!value.isEmpty()) fail("NST는 숫자 6자리로 입력해 주세요.");
                    car.put("FOM_NM", "");
                    car.put("LOW_POLLUTION_KD", null);
                    saveLowPollutionKind = true;
                }
            } else if (nst != null) fail("NST는 문자로 입력해 주세요.");
            if (suppliedCar.containsKey("ECO_YN")) {
                String ecoYn = text(suppliedCar, "ECO_YN");
                if (!Set.of("Y", "N").contains(ecoYn)) fail("저공해감면 여부를 확인해 주세요.");
                car.put("ECO_YN", ecoYn);
            }
            if ("LEASE".equals(text(car, "TASK_CD"))) {
                boolean userLease = "C".equals(text(car, "PROC_CD"));
                String baseId = text(car, "BASE_BRANCH_ID");
                // 일반 리스도 신청 시 새로 선택한 리스사가 해당 회사의 본점인지 확인한다.
                if ((userLease || "REQUEST".equals(action)) && !baseId.isEmpty()
                        && !baseId.equals(text(map(original, "dsNewCar"), "BASE_BRANCH_ID"))
                        && rows(original.get("dsBaseList")).stream().noneMatch(row -> baseId.equals(text(row, "BASE_ID"))
                                && text(row, "BASE_NM").contains("(본점)"))) {
                    fail("리스사를 다시 선택해 주세요.");
                }
                if (userLease && suppliedCar.containsKey("IMSIGV_DT")) {
                    String endDate = text(suppliedCar, "IMSIGV_DT");
                    try { car.put("IMSIGV_DT", endDate.isEmpty() ? "" : LocalDate.parse(endDate)); }
                    catch (DateTimeParseException e) { fail("리스 종료일을 확인해 주세요."); }
                }
            }
        }
        if (Set.of("06", "09", "12", "13", "15").contains(text(car, "NTAX_TRGET_CD"))) car.put("NTAX_TRGET_GR_CD", "D");
        car.put("CARID_NO", text(car, "CARID_NO").toUpperCase());
        String selected = text(car, "REQ_CAR_NO");
        if (!"DELETE".equals(action) && !selected.isEmpty() && !selected.equals(text(map(original, "dsNewCar"), "REQ_CAR_NO"))) {
            Integer owned = common.select(Map.of("SERVICE_ID", id, "CAR_NO", selected, "CARID_NO", text(car, "CARID_NO")), "countWSelectedNumplate");
            if (id.isEmpty() || owned == null || owned != 1) fail("현재 신청에서 선택한 번호판이 아닙니다.");
        }
        // 관청 발급 번호·등록 정보·금액은 요청값으로 덮어쓰지 않는다.
        Map<String, Object> detach = merge(map(original, "dsCarNoDetach"), map(request, "dsCarNoDetach"), "CUSTOMER_NM", "HOLE_YN", "SEAL_YN");
        // 첨부서류 고객 링크는 기존 토큰을 유지하고, 처음 발송할 때만 저장한다.
        String token = text(map(request, "dsCarNoDetach"), "TOKEN");
        if (!"DELETE".equals(action) && text(detach, "TOKEN").isEmpty() && !token.isEmpty()) {
            if (!token.matches("[A-Za-z0-9]{8}")) fail("첨부서류 링크 토큰이 올바르지 않습니다.");
            Integer count = common.select(Map.of("TOKEN", token, "SERVICE_ID", id), "selectTokenCnt");
            if (count == null || count != 0) fail("첨부서류 링크 토큰이 중복되었습니다. 다시 시도해 주세요.");
            detach.put("TOKEN", token);
        }
        detach.putIfAbsent("HOLE_YN", "02"); detach.putIfAbsent("SEAL_YN", "02");
        List<Map<String, Object>> owners = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            String key = i == 0 ? "dsOwnerInfo" : "dsOwnerInfo1";
            Map<String, Object> owner = new HashMap<>(map(original, key));
            if (!owner.containsKey("DEBTOR_REG_NO")) owner.put("DEBTOR_REG_NO", owner.get("REG_NO"));
            if (!owner.containsKey("DEBTOR_BIZ_NO")) owner.put("DEBTOR_BIZ_NO", owner.get("BIZ_NO"));
            if (!owner.containsKey("DEBTOR_TEL_NO")) owner.put("DEBTOR_TEL_NO", owner.get("DSIGN_HP_NO"));
            owner = merge(owner, map(request, key), OWNER_FIELDS);
            owner.putIfAbsent("SEQ", i);
            owners.add(owner);
        }
        
        Map<String, Object> tax = merge(map(original, "dsTaxReceipt"), map(request, "dsTaxReceipt"), TAX_FIELDS);
        car.put("CARP_MAIL", text(car, "CARP_MAIL"));
        clearCashTaxFields(tax);
        if ("DELETE".equals(action)) {
            car = new HashMap<>(map(original, "dsNewCar"));
            detach = new HashMap<>(map(original, "dsCarNoDetach"));
            owners = List.of(new HashMap<>(map(original, "dsOwnerInfo")), new HashMap<>(map(original, "dsOwnerInfo1")));
            tax = new HashMap<>(map(original, "dsTaxReceipt"));
        } else {
            // WB001의 현금/할부·일반 리스·이용자명의리스 모두 등록증 이메일 두 개를 같은 컬럼에 저장한다.
            // 지점 설정은 클라이언트 요청값을 신뢰하지 않고 초기화·상세조회에서 읽은 DB 원본으로 판단한다.
            Map<String, Object> branch = rows(original.get("dsBranchList")).stream()
                    .filter(row -> text(row, "COMPANY_ID").equals(text(service, "COMPANY_ID"))
                            && text(row, "BRANCH_ID").equals(text(service, "BRANCH_ID")))
                    .findFirst().orElse(Map.of());
            // 일반 리스 계약자 분리는 WB001에서만 켠다. WB002 저장 경로는 종전 검증을 사용한다.
            validate(service, car, detach, owners, tax, "REQUEST".equals(action), true, "Y".equals(text(branch, "CARP_POST_YN")), true);
        }
        if ("REQUEST".equals(action)) {
            if (!WB001_PLATE_TYPES.contains(text(car, "NUMPLATE_GB"))) fail("선택할 수 없는 번호판 종류입니다.");
            Set<String> required = NewcarWValidation.requiredAttachmentCodes(car, owners.getFirst());
            if (!required.isEmpty()) {
                if (id.isEmpty()) fail("먼저 저장한 후 필수 첨부서류와 서명을 완료해 주세요.");
                for (Map<String, Object> fileInfo : attach.getAttachFiles(id, null, user)) {
                    required.remove(text(fileInfo, "CODE"));
                }
                if (!required.isEmpty()) fail("신청 전에 필수 첨부서류와 전자서명을 확인해 주세요.");
            }
        }

        if (certificateValues != null) {
            if (!text(car, "CARID_NO").equals(text(certificateValues, "carIdNo").toUpperCase())) fail("현재 신청과 제작증의 차대번호가 다릅니다.");
            String originalVin = text(map(original, "dsNewCar"), "CARID_NO");
            if (!originalVin.isEmpty() && !originalVin.equals(text(car, "CARID_NO"))) fail("저장된 신청과 제작증의 차대번호가 다릅니다.");
            putNonBlank(car, "CAR_NM", certificateValues.get("carName"));
            putNonBlank(car, "MADE_DT", certificateValues.get("manufactureDate"));
        }

        Map<String, Object> estimate = map(request, "dsEstimate");
        String key = text(suppliedCar, "NST_SPEC_KEY");
        boolean hasVehicleInfo = !"DELETE".equals(action) && (certificateValues != null || !estimate.isEmpty() || !key.isEmpty());
        if (hasVehicleInfo && (!estimate.isEmpty() || !key.isEmpty())) {
            Map<String, Object> spec = resolveNstSpec(findNstSpecCandidates(text(car, "FOM_NM")), key);
            if (!key.isEmpty()) {
                car.put("NST_SPEC_KEY", key);
                appendNstMemo(car, spec);
            }
            for (String name : List.of("MADE_YY", "CAR_CC", "GETIN_NO", "CAR_KD", "CAR_KD_CD", "FM_NM", "FUEL_CD", "COLOR_GB", "SPMNNO", "LOW_POLLUTION_YN")) {
                // 명시적으로 선택한 후보의 빈 필드에는 이전 제원값이 남지 않게 한다.
                if (!key.isEmpty() && spec.get(name) == null) car.put(name, "");
                else putNonBlank(car, name, spec.get(name));
            }
            car.put("VH_TY_CD", "Y".equalsIgnoreCase(text(spec, "MULTI_PURPOSE_YN")) ? "3" : "");
        }
        List<Map<String, Object>> payments = rows(original.get("dsPaymentList"));
        if (!"DELETE".equals(action) && !estimate.isEmpty()) payments = applyEstimate(request, car, payments, map(original, "dsWorkCp"));
        if (!key.isEmpty() && text(car, "MEMO_TX").length() > 2000) fail("NST 선택 내역을 기록할 수 있도록 메모를 줄여 주세요.");
        if ("REQUEST".equals(action)) {
            if (estimate.isEmpty()) fail("예상금액계산 후 확인을 눌러 주세요.");
            service.put("PROC_ST", "A".equals(text(car, "PAY_GB")) ? "S_WAIT" : "P_REQ");
            service.put("JUDGE_ST", "A".equals(text(car, "PAY_GB")) ? "S_WAIT" : "");
        } else if ("DELETE".equals(action)) {
            service.put("PROC_ST", "DEL"); service.put("JUDGE_ST", "DEL");
        } else if (id.isEmpty() || "INPUT".equals(text(service, "PROC_ST"))) service.put("PROC_ST", "SAV");
        Map<String, Object> data = new HashMap<>();
        data.put("dsService", service); data.put("dsNewCar", car); data.put("dsCarNoDetach", detach);
        data.put("dsOwnerInfo", owners.get(0)); data.put("dsOwnerInfo1", owners.get(1));
        data.put("dsPaymentList", payments); data.put("dsTaxReceipt", tax);
        // 제작증은 검증·값 추출에만 사용하며 원본 파일은 보관하지 않는다.
        boolean stagedRequest = hasVehicleInfo && "REQUEST".equals(action);
        Map<String, Object> saveData = data;
        if (stagedRequest) {
            // 차량제원 저장 실패 시 관청 신청이 먼저 진행되지 않도록 한다.
            saveData = new HashMap<>(data);
            Map<String, Object> draftService = new HashMap<>(service);
            draftService.put("PROC_ST", id.isEmpty() ? "SAV" : text(map(original, "dsService"), "PROC_ST"));
            draftService.put("JUDGE_ST", text(map(original, "dsService"), "JUDGE_ST"));
            saveData.put("dsService", draftService);
        }
        Map<String, Object> response = stagedRequest && !id.isEmpty()
                ? legacy.processWb001Application(saveData, user) : legacy.processNewCar(saveData, user);
        Map<String, Object> result = successfulResult(response);
        if (saveLowPollutionKind) {
            Map<String, Object> eco = new HashMap<>();
            eco.put("SERVICE_ID", result.get("SERVICE_ID"));
            eco.put("LOW_POLLUTION_KD", car.get("LOW_POLLUTION_KD"));
            // 미해당으로 바뀐 건의 기존 종류도 지워야 하므로 NULL을 그대로 저장한다.
            if (common.update(eco, "updateWb001LowPollutionKind") != 1) {
                throw new BusinessException("저공해발급 종류를 저장하지 못했습니다.", 409);
            }
        }
        if (hasVehicleInfo && common.update(merge(car, Map.of("SERVICE_ID", result.get("SERVICE_ID")), "SERVICE_ID"), "updateWCarSpec") != 1) {
            throw new BusinessException("제작증 차량정보를 저장하지 못했습니다.", 409);
        }
        if (stagedRequest) {
            service.put("SERVICE_ID", result.get("SERVICE_ID"));
            // 임시저장일과 달라도 번호 미선택 재안내는 실제 신청일을 기준으로 한다.
            service.put("REQUEST_DT", LocalDate.now(ZoneId.of("Asia/Seoul")).toString());
            response = legacy.processWb001Application(data, user);
            successfulResult(response);
        }
        return response;
    }
    
    // WB002 전용 저장·신청: 예상금액 계산과 차량제원 조회를 요구하지 않는다.
    private Map<String, Object> saveWB002(Map<String, Object> request, String action, MultipartFile file, UserDto user, Map<String, Object> certificateValues) {
        String id = text(map(request, "dsService"), "SERVICE_ID");
        Map<String, Object> original;
        if (id.isEmpty()) {
            if ("DELETE".equals(action)) fail("삭제할 접수번호가 없습니다.");
            ServiceAccessGuard.listAccessScopeFor(user);
            original = legacy.initNewCar(user);
        } else {
            access.requireAccess(user, id, "SAVE".equals(action) ? ServiceAction.UPDATE_SERVICE : ServiceAction.CHANGE_STATUS);
            Map<String, Object> locked = common.select(Map.of("SERVICE_ID", id), "selectWNewcarServiceForUpdate");
            if (locked == null || !"WB002".equals(text(locked, "COMPANY_ID"))) throw new BusinessException("접근할 수 없는 신청건입니다.", 403);
            checkEditable(locked);
            original = legacy.getNewCarDetail(user, id);
        }
        Map<String, Object> service = merge(map(original, "dsService"), map(request, "dsService"), "LINK_ID");
        service.put("SERVICE_ID", id);
        service.put("WORK_CD", "010");
        Map<String, Object> car = new HashMap<>(map(original, "dsNewCar"));
        if (id.isEmpty()) {
            Map<String, Object> defaults = Map.ofEntries(Map.entry("PROC_CD", "I"), Map.entry("TASK_CD", "NORML"), Map.entry("REG_GB", "B"),
                Map.entry("RATIO_NO", "100"), Map.entry("CAR_US", "2"), Map.entry("IMSINUM_YN", "N"), Map.entry("PAY_GB", "A"),
                Map.entry("PAY_ME", "B"), Map.entry("PAY_ST", "N"), Map.entry("CARD_YN", "N"), Map.entry("BOND_YN", "N"),
                Map.entry("STAMP_GB", "TOTAL"), Map.entry("NTAX_TRGET_GR_CD", "0"), Map.entry("NTAX_APPLC_CD", "0"), Map.entry("NTAX_WHO", "REPRE"));
            defaults.forEach(car::putIfAbsent);
        }
        car = merge(car, map(request, "dsNewCar"), CAR_FIELDS);
        if (Set.of("06", "09", "12", "13", "15").contains(text(car, "NTAX_TRGET_CD"))) car.put("NTAX_TRGET_GR_CD", "D");
        car.put("CARID_NO", text(car, "CARID_NO").toUpperCase());
        String selected = text(car, "REQ_CAR_NO");
        if (!"DELETE".equals(action) && !selected.isEmpty() && !selected.equals(text(map(original, "dsNewCar"), "REQ_CAR_NO"))) {
            Integer owned = common.select(Map.of("SERVICE_ID", id, "CAR_NO", selected, "CARID_NO", text(car, "CARID_NO")), "countWSelectedNumplate");
            if (id.isEmpty() || owned == null || owned != 1) fail("현재 신청에서 선택한 번호판이 아닙니다.");
        }
        // DB의 관청 발급 저공해 정보·등록 정보·금액은 요청값으로 덮어쓰지 않는다.
        Map<String, Object> detach = merge(map(original, "dsCarNoDetach"), map(request, "dsCarNoDetach"), "CUSTOMER_NM", "HOLE_YN", "SEAL_YN");
        detach.putIfAbsent("HOLE_YN", "02"); detach.putIfAbsent("SEAL_YN", "02");
        List<Map<String, Object>> owners = new ArrayList<>();
        for (int i = 0; i < 2; i++) {
            String key = i == 0 ? "dsOwnerInfo" : "dsOwnerInfo1";
            Map<String, Object> owner = new HashMap<>(map(original, key));
            if (!owner.containsKey("DEBTOR_REG_NO")) owner.put("DEBTOR_REG_NO", owner.get("REG_NO"));
            if (!owner.containsKey("DEBTOR_BIZ_NO")) owner.put("DEBTOR_BIZ_NO", owner.get("BIZ_NO"));
            if (!owner.containsKey("DEBTOR_TEL_NO")) owner.put("DEBTOR_TEL_NO", owner.get("DSIGN_HP_NO"));
            owner = merge(owner, map(request, key), OWNER_FIELDS);
            owner.putIfAbsent("SEQ", i);
            owners.add(owner);
        }
        Map<String, Object> tax = merge(map(original, "dsTaxReceipt"), map(request, "dsTaxReceipt"), TAX_FIELDS);
        car.put("CARP_MAIL", text(car, "CARP_MAIL"));
        if ("CASH".equals(text(tax, "GUBUN"))) {
            for (String key : List.of("NAME", "COMPANY_NM", "ADDR", "ADDR_DT", "POST_NO", "BUSINESS_TYPE", "INDUSTRY_TYPE", "MAIL1", "MAIL2")) tax.put(key, "");
        }
        if ("SAVE".equals(action)) {
            // 저장: 차대번호 등 기본값을 검사하고 입력정보를 보관한다.
            validate(service, car, detach, owners, tax, false);
            car.put("PAY_GB", "A");
            if (id.isEmpty() || "INPUT".equals(text(service, "PROC_ST"))) service.put("PROC_ST", "SAV");
        } else if ("REQUEST".equals(action)) {
            // 신청: 기존 필수값을 검사한 뒤 후납 심사대기로 즉시 관청에 전송한다.
            validate(service, car, detach, owners, tax, true);
            if (!Set.of("F", "7", "FG", "2", "2G").contains(text(car, "NUMPLATE_GB"))) fail("선택할 수 없는 번호판 종류입니다.");
            car.put("PAY_GB", "A");
            service.put("PROC_ST", "S_WAIT");
            service.put("JUDGE_ST", "S_WAIT");
        } else if ("DELETE".equals(action)) {
            car = new HashMap<>(map(original, "dsNewCar"));
            detach = new HashMap<>(map(original, "dsCarNoDetach"));
            owners = List.of(new HashMap<>(map(original, "dsOwnerInfo")), new HashMap<>(map(original, "dsOwnerInfo1")));
            tax = new HashMap<>(map(original, "dsTaxReceipt"));
            service.put("PROC_ST", "DEL");
            service.put("JUDGE_ST", "DEL");
        }

        if (certificateValues != null) {
            if (!text(car, "CARID_NO").equals(text(certificateValues, "carIdNo").toUpperCase())) fail("현재 신청과 제작증의 차대번호가 다릅니다.");
            String originalVin = text(map(original, "dsNewCar"), "CARID_NO");
            if (!originalVin.isEmpty() && !originalVin.equals(text(car, "CARID_NO"))) fail("저장된 신청과 제작증의 차대번호가 다릅니다.");
            putNonBlank(car, "CAR_NM", certificateValues.get("carName"));
            putNonBlank(car, "MADE_DT", certificateValues.get("manufactureDate"));
        }

        List<Map<String, Object>> payments = rows(original.get("dsPaymentList"));
        if (!"DELETE".equals(action)) payments = applyWB002Charges(car, payments, map(original, "dsWorkCp"), text(service, "REQUEST_DT"));
        Map<String, Object> data = new HashMap<>();
        data.put("dsService", service); data.put("dsNewCar", car); data.put("dsCarNoDetach", detach);
        data.put("dsOwnerInfo", owners.get(0)); data.put("dsOwnerInfo1", owners.get(1));
        data.put("dsPaymentList", payments); data.put("dsTaxReceipt", tax);
        if ("REQUEST".equals(action) && id.isEmpty()) {
            // 접수번호를 먼저 생성해 관청에 전송하는 공동소유자 정보에도 같은 번호를 사용한다.
            Map<String, Object> draft = new HashMap<>(data);
            Map<String, Object> draftService = new HashMap<>(service);
            draftService.put("PROC_ST", "SAV"); draftService.put("JUDGE_ST", "");
            draft.put("dsService", draftService);
            Map<String, Object> result = successfulResult(legacy.processNewCar(draft, user));
            service.put("SERVICE_ID", result.get("SERVICE_ID"));
        }
        Map<String, Object> response = legacy.processNewCar(data, user);
        successfulResult(response);
        return response;
    }

    private static Map<String, Object> successfulResult(Map<String, Object> response) {
        Map<String, Object> result = map(response, "data");
        if (!Boolean.TRUE.equals(response.get("success")) || !"0".equals(text(result, "RESULT_CD"))) {
            throw new BusinessException("저장·신청을 완료하지 못했습니다. 입력 내용을 확인하고 다시 시도해 주세요.", 409);
        }
        return result;
    }

    static void checkEditable(Map<String, Object> service) {
        String state = text(service, "PROC_ST");
        if (!EDITABLE_STATES.contains(state) || (!text(service, "JUDGE_ST").isEmpty() && !Set.of("RET", "DEL").contains(state))) {
            throw new BusinessException("현재 신청·심사 상태에서는 수정할 수 없습니다.", 409);
        }
    }
    static void requireCompany(UserDto user) {
        if (user == null || !("WB001".equals(user.getCOMPANY_ID()) || "WB002".equals(user.getCOMPANY_ID()))) throw new BusinessException("WB001 또는 WB002 담당자만 사용할 수 있습니다.", 403);
    }
    public Path registrationPaper(String id, UserDto user, boolean tiff) {
        requireCompany(user);
        if (tiff && !"WB001".equals(user.getCOMPANY_ID())) throw new BusinessException("등록증 TIF 저장 권한이 없습니다.", 403);
        access.requireAccess(user, id, ServiceAction.READ_ATTACHMENT);
        Map<String, Object> detail = legacy.getNewCarDetail(user, id);
        Map<String, Object> service = map(detail, "dsService");
        Map<String, Object> car = map(detail, "dsNewCar");
        if (!user.getCOMPANY_ID().equals(text(service, "COMPANY_ID"))) throw new BusinessException("접근할 수 없는 신청건입니다.", 403);
        String date = text(service, "JUDGE_DT").replaceAll("[^0-9]", "");
        if (date.length() < 8 || text(car, "CAR_NO").isEmpty()) throw new BusinessException("아직 등록증이 준비되지 않았습니다.", 404);
        if (tiff) {
            boolean enabled = rows(detail.get("dsBranchList")).stream().anyMatch(branch ->
                    text(service, "COMPANY_ID").equals(text(branch, "COMPANY_ID"))
                    && text(service, "BRANCH_ID").equals(text(branch, "BRANCH_ID"))
                    && "Y".equals(text(branch, "CARP_SCAN_YN")));
            if (!enabled) throw new BusinessException("등록증 조회 권한이 없습니다.", 403);
            LocalDate registered = LocalDate.parse(date.substring(0, 8), DateTimeFormatter.BASIC_ISO_DATE);
            LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));
            if (registered.isAfter(today) || today.isAfter(registered.plusDays(7))) {
                throw new BusinessException("등록일로부터 7일까지만 등록증 다운로드가 가능합니다.", 403);
            }
        }
        try {
            Path path = CarPaperFiles.resolve(attach.getServerAddress("IP"), date.substring(2, 8), text(car, "CAR_NO"));
            if (!Files.isRegularFile(path)) throw new BusinessException("등록증 파일이 없습니다.", 404);
            return path;
        } catch (IllegalArgumentException e) { throw new BusinessException("등록증 정보가 올바르지 않습니다.", 400); }
    }
    @SuppressWarnings("unchecked")
    static Map<String, Object> map(Map<String, Object> source, String key) {
        Object value = source.get(key);
        return value instanceof Map<?, ?> ? (Map<String, Object>) value : Map.of();
    }
    private static Map<String, Object> merge(Map<String, Object> original, Map<String, Object> supplied, String... keys) {
        Map<String, Object> result = new HashMap<>(original);
        for (String key : keys) if (supplied.containsKey(key)) result.put(key, supplied.get(key));
        return result;
    }
    private static void putNonBlank(Map<String, Object> row, String key, Object value) {
        if (value != null && !value.toString().isBlank()) row.put(key, value);
    }
    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> rows(Object source) {
        List<Map<String, Object>> result = new ArrayList<>();
        if (source instanceof List<?> list) for (Object row : list) result.add(new HashMap<>((Map<String, Object>) row));
        return result;
    }
    static List<Map<String, Object>> applyEstimate(Map<String, Object> request, Map<String, Object> car,
            List<Map<String, Object>> original, Map<String, Object> workCp) {
        // 실제 취득세 전자납부번호가 수신된 뒤에는 예상 계산으로 입금 기준액·실제 부과액을 덮어쓰지 않는다.
        if (original.stream().anyMatch(row -> "ACQ".equals(text(row, "PAY_KD")) && !text(row, "VBANK_NO").isEmpty())) {
            fail("실제 부과금액이 수신된 신청건은 예상금액을 다시 반영할 수 없습니다. 새로고침 후 확인해 주세요.");
        }
        Map<String, Object> estimate = map(request, "dsEstimate");
        Map<String, Object> inputs = map(estimate, "INPUTS");
        for (String name : ESTIMATE_INPUTS) {
            if (!text(car, name).equals(text(inputs, name))) fail("계산 조건이 변경되었습니다. 예상금액을 다시 계산해 주세요.");
        }
        Object incoming = request.get("dsPaymentList");
        if (!(incoming instanceof List<?>)) fail("예상 결제정보를 확인해 주세요.");
        List<Map<String, Object>> payments = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        BigDecimal total = BigDecimal.ZERO;
        BigDecimal bondBase = BigDecimal.ZERO;
        for (Object value : (List<?>) incoming) {
            if (!(value instanceof Map<?, ?>)) fail("예상 결제정보를 확인해 주세요.");
            @SuppressWarnings("unchecked") Map<String, Object> row = (Map<String, Object>) value;
            String kind = text(row, "PAY_KD");
            Map<String, Object> saved = original.stream().filter(item -> kind.equals(text(item, "PAY_KD"))).findFirst().orElse(Map.of());
            if (!PAYMENT_KINDS.contains(kind)) {
                if (saved.isEmpty()) fail("예상 결제항목을 확인해 주세요.");
                continue;
            }
            if (!seen.add(kind)) fail("예상 결제항목을 확인해 주세요.");
            BigDecimal amount = estimateAmount(row, "PAY_AMT");
            if (amount.compareTo(estimateAmount(row, "PRE_PAY_AMT")) != 0) fail("예상 결제금액이 일치하지 않습니다.");
            boolean alreadyPaid = "Y".equals(text(saved, "PAY_ST")) || !text(saved, "PAY_DT").isEmpty();
            if (alreadyPaid
                    && (amount.compareTo(number(saved, "PAY_AMT")) != 0 || ("BOND".equals(kind)
                        && estimateAmount(row, "REAL_ALOAN").compareTo(number(saved, "REAL_ALOAN")) != 0))) fail("납부 완료된 결제정보는 변경할 수 없습니다.");
            // 한성의 미납 번호판대는 선택된 종류와 관계없이 일괄 요금을 검증한다.
            if ("TNUM".equals(kind) && !alreadyPaid && WB001_PLATE_TYPES.contains(text(car, "NUMPLATE_GB"))
                    && amount.compareTo(WB001_PLATE_FEE) != 0) fail("번호판대가 변경되었습니다. 예상금액을 다시 계산해 주세요.");
            if ("FEE".equals(kind)) {
                Map<String, Object> fee = workCp.containsKey("FEE") ? workCp : saved;
                if (!fee.isEmpty() && amount.compareTo(number(fee, workCp.containsKey("FEE") ? "FEE" : "PAY_AMT")) != 0) fail("등록수수료가 서버 기준값과 다릅니다.");
            }
            Map<String, Object> payment = new HashMap<>(saved);
            payment.put("PAY_KD", kind); payment.put("PRE_PAY_AMT", amount); payment.put("PAY_AMT", amount);
            payment.putIfAbsent("PAY_OP", "Y"); payment.putIfAbsent("PAY_ST", "N");
            if ("BOND".equals(kind)) {
                bondBase = estimateAmount(row, "REAL_ALOAN");
                payment.put("REAL_ALOAN", bondBase);
                car.put("BOND_AMT", amount);
            }
            payments.add(payment);
            if (!("ACQ".equals(kind) && "Y".equals(text(car, "CARD_YN")))) total = total.add(amount);
        }
        if (!seen.equals(PAYMENT_KINDS)) fail("예상 결제항목이 누락되었습니다.");
        original.stream().filter(row -> !PAYMENT_KINDS.contains(text(row, "PAY_KD"))).forEach(row -> payments.add(new HashMap<>(row)));
        String applyCode = text(estimate, "NTAX_APPLC_CD");
        if (!Set.of("0", "11").contains(applyCode)) fail("비과세 적용구분을 확인해 주세요.");
        car.put("NTAX_APPLC_CD", applyCode); car.put("STANDARD_AMT", number(car, "BUY_AMT"));
        car.put("PREREG_AMT", total); car.put("TOTAL_AMT", total);
        appendEstimateMemo(car, estimate, bondBase, total);
        return payments;
    }

    // 저장할 결제금액으로 메모를 만들고 직전과 동일한 계산은 다시 추가하지 않는다.
    private static void appendEstimateMemo(Map<String, Object> car, Map<String, Object> estimate,
            BigDecimal bondBase, BigDecimal total) {
        BigDecimal paid = number(car, "BOND_AMT");
        String bondText;
        if (bondBase.signum() == 0 && paid.signum() == 0) {
            bondText = "채권 면제 0원";
        } else if ("BUY".equals(text(car, "BOND_DC"))) {
            bondText = String.format(Locale.KOREA, "채권 매입 %,d원", paid.toBigInteger());
        } else {
            bondText = String.format(Locale.KOREA, "채권 매도 %,d원 → %,d원",
                    bondBase.toBigInteger(), paid.toBigInteger());
            if (estimate.get("BOND_DISCOUNT_RATE") instanceof Number) {
                BigDecimal rate = number(estimate, "BOND_DISCOUNT_RATE");
                if (rate.signum() >= 0 && rate.compareTo(BigDecimal.ONE) <= 0
                        && bondBase.multiply(rate).setScale(0, RoundingMode.DOWN).compareTo(paid) == 0) {
                    bondText = String.format(Locale.KOREA, "채권 매도 %,d원 × %s%% = %,d원",
                            bondBase.toBigInteger(), rate.movePointRight(2).stripTrailingZeros().toPlainString(),
                            paid.toBigInteger());
                }
            }
        }
        String detail = String.format(Locale.KOREA, " / 공급가액 %,d원 / %s / 입금액 %,d원",
                number(car, "BUY_AMT").toBigInteger(), bondText, total.toBigInteger());
        String memo = car.get("MEMO_TX") instanceof String existing ? existing : "";
        String prefix = "[금액계산] ";
        int last = memo.lastIndexOf("\n" + prefix);
        String lastCalculation = last >= 0 ? memo.substring(last + 1) : memo;
        if (lastCalculation.startsWith(prefix) && lastCalculation.lines().findFirst().orElse("").endsWith(detail)) {
            return;
        }
        String timestamp = LocalDateTime.now(ZoneId.of("Asia/Seoul")).format(DateTimeFormatter.ofPattern("MM-dd HH:mm"));
        car.put("MEMO_TX", (memo.isBlank() ? "" : memo + "\n") + prefix + timestamp + detail);
    }

    static List<Map<String, Object>> applyWB002Charges(Map<String, Object> car,
            List<Map<String, Object>> original, Map<String, Object> workCp, String requestDate) {
        String address = text(car, "BASE_ADDRESS");
        Map<String, BigDecimal> amounts = new HashMap<>();
        amounts.put("INJI", BigDecimal.valueOf(3000));
        amounts.put("STAMP", BigDecimal.valueOf(address.isEmpty() ? 0 : address.split("\\s+")[0].equals("인천광역시") ? 2000 : 2500));
        String plate = text(car, "NUMPLATE_GB");
        String ymd = requestDate.isBlank() ? LocalDate.now(ZoneId.of("Asia/Seoul")).format(DateTimeFormatter.BASIC_ISO_DATE)
                : requestDate.replace("-", "");
        int fee = switch (plate) {
            case "F", "FG" -> 21400;
            case "7" -> 20000;
            case "2", "2G" -> 7700;
            default -> 0;
        };
        if (fee > 0 && ymd.compareTo("20270101") >= 0) fee = 38400;
        amounts.put("TNUM", BigDecimal.valueOf(fee));
        if (!text(workCp, "FEE").isEmpty()) amounts.put("FEE", number(workCp, "FEE"));
        List<Map<String, Object>> payments = new ArrayList<>();
        BigDecimal total = BigDecimal.ZERO;
        for (Map<String, Object> row : original) {
            Map<String, Object> payment = new HashMap<>(row);
            String kind = text(row, "PAY_KD");
            BigDecimal amount = number(row, "PAY_AMT");
            if (amounts.containsKey(kind) && !"Y".equals(text(row, "PAY_ST")) && text(row, "PAY_DT").isEmpty()) {
                amount = amounts.get(kind);
                payment.put("PRE_PAY_AMT", amount); payment.put("PAY_AMT", amount);
            }
            payments.add(payment);
            if (!("ACQ".equals(kind) && "Y".equals(text(car, "CARD_YN")))) total = total.add(amount);
        }
        car.put("PREREG_AMT", total); car.put("TOTAL_AMT", total);
        return payments;
    }

    private static BigDecimal estimateAmount(Map<String, Object> row, String name) {
        if (text(row, name).isEmpty()) fail("예상 결제금액이 누락되었습니다.");
        BigDecimal amount = number(row, name);
        if (amount.signum() < 0 || amount.stripTrailingZeros().scale() > 0 || amount.compareTo(new BigDecimal("999999999999999")) > 0) fail("예상 결제금액을 확인해 주세요.");
        return amount;
    }
}
