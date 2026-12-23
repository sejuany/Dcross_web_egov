package com.dacos.constructequip;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.dacos.auth.dto.UserDto;
import com.dacos.common.BusinessException;
import com.dacos.common.CommonService;
import com.dacos.common.ServiceAccessGuard;
import com.dacos.common.ServiceAccessGuard.ListAccessScope;
import com.dacos.common.ServiceAccessGuard.ServiceAction;
import com.dacos.constructequip.dto.ConstructEquipSearchRequest;
import com.dacos.constructequip.mapper.ConstructEquipMapper;
import com.dacos.mortgageerase.mapper.MortgageEraseMapper;
import com.fasterxml.jackson.databind.JsonNode;

/** 건설기계 서비스. */
@Service
public class ConstructEquipService {

    private static final Logger logger = LoggerFactory.getLogger(ConstructEquipService.class);
    private static final String CE_ERASE_WORK_CD = "041";
    private static final String PAYMENT_CONFIG_WORK_CD = "001";
    private static final Set<String> CE_LIST_OPERATOR_IDS = Set.of(
            "dacos", "call01", "call09", "call17", "call08",
            "call30", "call22", "call26", "call34", "call40");
    private static final List<String> CE_LINK_FIELDS = List.of(
            "SERVICE_ID", "WORK_CD", "CAR_NO", "MORT_NM", "REG_GB", "REG_NO",
            "BOND_AMT", "PROC_ST", "COMPANY_ID", "MEMBER_ID", "REQUEST_DT",
            "EULBU_NO", "CARID_NO", "CAR_NM", "CAR_KD", "CAR_US", "CAR_YY",
            "CARREG_DT", "MORT_CT", "DIST_CT", "COMPANY_NM", "COMPANY_NO",
            "PAY_GB", "PAY_ME", "GOVT_ID");

    private final ConstructEquipMapper constructEquipMapper;
    private final MortgageEraseMapper mortgageEraseMapper;
    private final CommonService commonService;
    private final ServiceAccessGuard serviceAccessGuard;

    public ConstructEquipService(
            ConstructEquipMapper constructEquipMapper,
            MortgageEraseMapper mortgageEraseMapper,
            CommonService commonService,
            ServiceAccessGuard serviceAccessGuard) {
        this.constructEquipMapper = constructEquipMapper;
        this.mortgageEraseMapper = mortgageEraseMapper;
        this.commonService = commonService;
        this.serviceAccessGuard = serviceAccessGuard;
    }

    public List<Map<String, Object>> getCeMortRegList(ConstructEquipSearchRequest request) {
        return constructEquipMapper.getCeMortRegList(request);
    }

    public Map<String, Object> getCeMortRegDetail(String serviceId) {
        Map<String, Object> detail = constructEquipMapper.getCeMortRegDetail(serviceId);
        if (detail == null || detail.isEmpty()) {
            throw new BusinessException("해당 서비스 ID의 데이터를 찾을 수 없습니다: " + serviceId, 404);
        }
        return detail;
    }

    public List<Map<String, Object>> getCeMortErsList(
            ConstructEquipSearchRequest request, UserDto user) {
        applyCeMortErsListScope(request, user);
        return constructEquipMapper.getCeMortErsList(request);
    }

    private void applyCeMortErsListScope(ConstructEquipSearchRequest request, UserDto user) {
        requireSearchDate(request.getSTART_DT());
        requireSearchDate(request.getEND_DT());
        request.setWORK_CD(CE_ERASE_WORK_CD);
        request.setCOMPANY_IDS(List.of());

        ListAccessScope scope = serviceAccessGuard.resolveListAccessScope(user);
        switch (scope.scope()) {
            case "GLOBAL" -> {
                request.setCOMPANY_ID(text(request.getCOMPANY_ID()));
                request.setBRANCH_ID("");
                request.setSANGSA_ID("");
                request.setMEMBER_ID("");
            }
            case "GOVERNMENT" -> {
                request.setCOMPANY_ID(text(request.getCOMPANY_ID()));
                request.setBRANCH_ID("");
                request.setSANGSA_ID("");
                request.setMEMBER_ID("");
                request.setGOVT_ID(scope.govtId());
                request.setPROC_ST("");
                request.setORDERBY("ASC");
            }
            case "COMPANY" -> {
                request.setCOMPANY_ID(scope.companyId());
                request.setBRANCH_ID("");
                request.setSANGSA_ID("");
                request.setMEMBER_ID("");
            }
            case "BRANCH" -> {
                request.setCOMPANY_ID(scope.companyId());
                request.setBRANCH_ID(scope.branchId());
                request.setSANGSA_ID("");
                request.setMEMBER_ID("");
            }
            case "TEAM" -> {
                request.setCOMPANY_ID(scope.companyId());
                request.setBRANCH_ID(scope.branchId());
                request.setSANGSA_ID(scope.sangsaId());
                request.setMEMBER_ID("");
            }
            case "OWNER" -> {
                request.setCOMPANY_ID(scope.companyId());
                request.setBRANCH_ID(scope.branchId());
                request.setSANGSA_ID("");
                request.setMEMBER_ID(scope.memberId());
            }
            case "RELATED_COMPANY" -> {
                String selectedCompany = text(request.getCOMPANY_ID());
                if (!selectedCompany.isEmpty()
                        && scope.companyIds().stream().noneMatch(selectedCompany::equalsIgnoreCase)) {
                    throw new BusinessException("조회할 수 없는 회사입니다.", 403);
                }
                request.setCOMPANY_IDS(scope.companyIds());
                request.setBRANCH_ID("");
                request.setSANGSA_ID("");
                request.setMEMBER_ID("");
            }
            default -> throw new BusinessException("조회 권한을 확인할 수 없습니다.", 403);
        }

        if (!"GOVERNMENT".equals(scope.scope())) {
            request.setJUDGE_ST("");
            request.setREAD_YN("");
            request.setORDERBY("DESC");
        }
        String memberGb = upper(user.getMEMBER_GB());
        if (!memberGb.startsWith("U") && !"GU".equals(memberGb)) {
            request.setIMPO_YN("");
            request.setAUTO_YN("");
        }
        if ("UU".equals(memberGb)
                && text(request.getCAR_NO()).isEmpty()
                && text(request.getPAY_NM()).isEmpty()) {
            throw new BusinessException("조회 조건을 입력하셔야 합니다.");
        }
    }

    public JsonNode getCeMortErsLedger(Map<String, Object> request, UserDto user) {
        requireCeListOperator(user);
        Map<String, Object> link = buildCeListActionRequest(
                request, user, "건설기계정보확인", false);
        JsonNode response = commonService.linkServer(link);
        assertLinkSuccess(response, "건설기계 원부 조회에 실패했습니다.");
        return response.path("returnMSG");
    }

    public JsonNode requestCeMortErsInfo(Map<String, Object> request, UserDto user) {
        requireCeListOperator(user);
        Map<String, Object> link = buildCeListActionRequest(request, user, "건기요청", true);
        JsonNode response = commonService.linkServer(link);
        assertLinkSuccess(response, "건설기계 요청에 실패했습니다.");
        return response.path("returnMSG");
    }

    @Transactional
    public JsonNode reimposeCeMortErs(Map<String, Object> request, UserDto user) {
        requireCeListOperator(user);
        String serviceId = text(request.get("SERVICE_ID"));
        serviceAccessGuard.requireAccess(user, serviceId, ServiceAction.CHANGE_STATUS);
        Map<String, Object> service = constructEquipMapper.getCeMortErsService(serviceId);
        requireCeEraseService(service);

        Map<String, Object> link = new LinkedHashMap<>();
        link.put("SID", "건기재부과요청");
        link.put("SERVICE_ID", serviceId);
        link.put("CAR_NO", text(service.get("CAR_NO")));
        link.put("GOVT_ID", text(service.get("GOVT_ID")));
        link.put("MEMBER_ID", text(user.getLOGIN_ID()));
        link.put("IMPO_YN", "R");
        JsonNode response = commonService.linkServer(link);
        assertLinkSuccess(response, "건설기계 재부과 요청에 실패했습니다.");

        constructEquipMapper.updateCeMortErsReimpose(Map.of(
                "SERVICE_ID", serviceId,
                "MEMBER_ID", text(user.getLOGIN_ID()),
                "IMPO_YN", "R"));
        return response.path("returnMSG");
    }

    private Map<String, Object> buildCeListActionRequest(
            Map<String, Object> request, UserDto user, String sid, boolean requestMode) {
        String serviceId = text(request.get("SERVICE_ID"));
        String searchCarNo = normalizeCeCarNo(request.get("SEARCH_CAR_NO"));
        Map<String, Object> link = new LinkedHashMap<>();
        link.put("SID", sid);

        Map<String, Object> service = serviceId.isEmpty()
                ? Map.of() : serviceAccessGuard.requireAccess(
                        user, serviceId, ServiceAction.READ_DETAIL);
        boolean useSelected = !service.isEmpty()
                && (searchCarNo.length() < 9
                    || searchCarNo.equalsIgnoreCase(text(service.get("CAR_NO"))));
        if (useSelected) {
            requireCeEraseService(service);
            Map<String, Object> mortgage = nullToMap(
                    constructEquipMapper.getCeMortErsMortgage(serviceId));
            Map<String, Object> company = nullToMap(
                    mortgageEraseMapper.getMortgageEraseCompany(text(service.get("COMPANY_ID"))));
            link.put("SERVICE_ID", serviceId);
            link.put("CAR_NO", text(service.get("CAR_NO")));
            link.put("GOVT_ID", text(service.get("GOVT_ID")));
            if (requestMode || searchCarNo.length() >= 9) {
                link.put("COMPANY_NO", text(company.get("COMPANY_NO")));
                link.put("BOND_AMT", text(mortgage.get("BOND_AMT")));
            }
            return link;
        }

        if (searchCarNo.length() < 9) {
            throw new BusinessException("조회할 건설기계 등록번호를 9자리 이상 입력해 주세요.");
        }
        validateCeCarNo(searchCarNo);
        link.put("CAR_NO", searchCarNo);
        link.put("GOVT_ID", "HAMYA");
        if (requestMode) {
            link.put("SERVICE_ID", "M040-"
                    + LocalDateTime.now().format(DateTimeFormatter.ofPattern("yyMMdd-HHmmss")));
        }
        return link;
    }

    private void requireCeListOperator(UserDto user) {
        String loginId = text(user.getLOGIN_ID()).toLowerCase(Locale.ROOT);
        if (CE_LIST_OPERATOR_IDS.stream().noneMatch(loginId::contains)) {
            throw new BusinessException("건설기계 원부 업무 처리 권한이 없습니다.", 403);
        }
    }

    private void requireSearchDate(String value) {
        if (value == null || !value.matches("\\d{8}")) {
            throw new BusinessException("조회 기간을 확인해 주세요.");
        }
    }

    public List<Map<String, Object>> getCeMortErsGroupList(ConstructEquipSearchRequest request) {
        return constructEquipMapper.getCeMortErsGroupList(request);
    }

    public Map<String, Object> getCeMortErsDetail(String serviceId, UserDto user) {
        serviceAccessGuard.requireAccess(user, serviceId, ServiceAction.READ_DETAIL);
        Map<String, Object> service = constructEquipMapper.getCeMortErsService(serviceId);
        requireCeEraseService(service);

        Map<String, Object> mortgage = nullToMap(
                constructEquipMapper.getCeMortErsMortgage(serviceId));
        Map<String, Object> result = new HashMap<>();
        result.put("service", service);
        result.put("mortgage", mortgage);
        result.put("carInfo", nullToMap(constructEquipMapper.getCeMortErsCarInfo(serviceId)));
        result.put("payments", constructEquipMapper.getCeMortErsPayments(serviceId));
        result.put("company", nullToMap(mortgageEraseMapper.getMortgageEraseCompany(
                Objects.toString(service.get("COMPANY_ID"), ""))));
        result.put("workCp", nullToMap(mortgageEraseMapper.getMortgageEraseWorkCp(
                Objects.toString(service.get("COMPANY_ID"), ""))));
        result.put("tax", nullToMap(mortgageEraseMapper.getMortgageEraseTax()));
        String phone = digits(mortgage.get("PAY_HP_NO"));
        result.put("smsInfo", phone.isEmpty() ? Map.of() : nullToMap(
                constructEquipMapper.getCeMortErsSmsInfo(serviceId, phone)));
        return result;
    }

    public Map<String, Object> initCeMortErsRequest(UserDto user) {
        String memberGb = upper(user.getMEMBER_GB());
        if ("GU".equals(memberGb) || List.of("UA", "UU", "UC").contains(memberGb)) {
            throw new BusinessException("신규 건설기계 말소 신청 권한이 없습니다.", 403);
        }

        String companyId = text(user.getCOMPANY_ID());
        Map<String, Object> company = nullToMap(
                mortgageEraseMapper.getMortgageEraseCompany(companyId));
        Map<String, Object> workCp = nullToMap(
                mortgageEraseMapper.getMortgageEraseWorkCp(companyId));
        Map<String, Object> tax = nullToMap(mortgageEraseMapper.getMortgageEraseTax());
        if (company.isEmpty() || workCp.isEmpty()) {
            throw new BusinessException("건설기계 말소 회사 및 결제 정보를 찾을 수 없습니다.");
        }

        Map<String, Object> service = new HashMap<>();
        service.put("WORK_CD", CE_ERASE_WORK_CD);
        service.put("COMPANY_ID", companyId);
        service.put("MEMBER_ID", text(user.getLOGIN_ID()));
        service.put("MEMBER_NM", text(user.getMEMBER_NM()));
        service.put("ASSOCIATION_ID", text(user.getASSOCIATION_ID()));
        service.put("BRANCH_ID", text(user.getBRANCH_ID()));
        service.put("SANGSA_ID", text(user.getSANGSA_ID()));
        service.put("GOVT_ID", text(workCp.get("GOVT_ID")));
        service.put("PROC_ST", "INPUT");
        service.put("JUDGE_ST", "");

        Map<String, Object> result = new HashMap<>();
        result.put("service", service);
        result.put("company", company);
        result.put("workCp", workCp);
        result.put("tax", tax);
        return result;
    }

    public JsonNode getCeLinkedCarInfo(Map<String, Object> request, UserDto user) {
        String memberGb = upper(user.getMEMBER_GB());
        if ("GU".equals(memberGb)) {
            throw new BusinessException("관청 사용자는 원부 연계 조회를 할 수 없습니다.", 403);
        }
        String carNo = normalizeCeCarNo(request.get("CAR_NO"));
        validateCeCarNo(carNo);
        String companyId = text(user.getCOMPANY_ID());
        Map<String, Object> company = mortgageEraseMapper.getMortgageEraseCompany(companyId);
        if (company == null || company.isEmpty()) {
            throw new BusinessException("저당권자 회사 정보를 찾을 수 없습니다.");
        }
        Map<String, Object> workCp = nullToMap(
                mortgageEraseMapper.getMortgageEraseWorkCp(companyId));
        if (workCp.isEmpty() || text(workCp.get("GOVT_ID")).isEmpty()) {
            throw new BusinessException("관청 연계 기본정보를 찾을 수 없습니다.");
        }
        List<Map<String, Object>> companyHistory = mortgageEraseMapper.getMortgageEraseCompanyHistory(
                companyId, text(company.get("ASSOCIATION_ID")));

        Map<String, Object> link = new LinkedHashMap<>();
        link.put("CAR_NO", carNo);
        link.put("SID", "말소가능여부");
        link.put("BOND_AMT", zeroToBlank(request.get("BOND_AMT")));
        link.put("COMPANY_ID", companyId);
        link.put("BIZ_NO", joinCompanyHistory(companyHistory, "BIZ_NO"));
        link.put("COMPANY_NO", joinCompanyHistory(companyHistory, "COMPANY_NO"));
        link.put("COMPANY_NM", joinCompanyHistory(companyHistory, "COMPANY_NM"));
        // 관청코드는 클라이언트 전송값을 믿지 않고 세션 회사의 설정을 사용한다.
        link.put("GOVT_ID", text(workCp.get("GOVT_ID")));
        JsonNode response = commonService.linkServer(link);
        assertLinkSuccess(response, "관청 건설기계 원부 연계에 실패했습니다.");
        return response.path("returnMSG");
    }

    public List<Map<String, Object>> getCeMortErsDuplicates(
            Map<String, Object> request, UserDto user) {
        String carNo = normalizeCeCarNo(request.get("CAR_NO"));
        validateCeCarNo(carNo);
        String eulbuNo = text(request.get("EULBU_NO"));
        if (eulbuNo.isEmpty()) {
            throw new BusinessException("을부번호가 없습니다.");
        }
        Map<String, Object> params = new HashMap<>();
        params.put("CAR_NO", carNo);
        params.put("EULBU_NO", eulbuNo);
        params.put("SERVICE_ID", text(request.get("SERVICE_ID")));
        params.put("COMPANY_ID", text(user.getCOMPANY_ID()));
        return constructEquipMapper.getCeMortErsDuplicates(params);
    }

    @Transactional
    public Map<String, Object> processCeMortErs(Map<String, Object> request, UserDto user) {
        Map<String, Object> service = map(request.get("service"));
        if ("GU".equals(upper(user.getMEMBER_GB()))) {
            return processGovernmentJudge(service, request, user);
        }

        Map<String, Object> mortgage = map(request.get("mortgage"));
        Map<String, Object> carInfo = map(request.get("carInfo"));
        String requestedStatus = upper(service.get("PROC_ST"));
        if (!List.of("SAV", "W_REQ", "C_REQ").contains(requestedStatus)) {
            throw new BusinessException("처리할 수 없는 신청 상태입니다.");
        }

        String carNo = normalizeCeCarNo(mortgage.get("CAR_NO"));
        validateCeCarNo(carNo);
        long bondAmount = longValue(mortgage.get("BOND_AMT"));
        if (bondAmount < 100000L) {
            throw new BusinessException("채권가액은 6자리 이상 입력해 주세요.");
        }

        String companyId = text(user.getCOMPANY_ID());
        Map<String, Object> company = nullToMap(
                mortgageEraseMapper.getMortgageEraseCompany(companyId));
        Map<String, Object> workCp = nullToMap(
                mortgageEraseMapper.getMortgageEraseWorkCp(companyId));
        Map<String, Object> tax = nullToMap(mortgageEraseMapper.getMortgageEraseTax());
        if (company.isEmpty() || workCp.isEmpty()) {
            throw new BusinessException("회사 및 결제 기본정보를 찾을 수 없습니다.");
        }

        if ("SU".equals(upper(user.getMEMBER_GB())) && "W_REQ".equals(requestedStatus)) {
            requestedStatus = "C_REQ";
        }
        String payGb = "P".equals(upper(mortgage.get("PAY_ME")))
                ? "B" : upper(workCp.get("PAYMENT_GB"));
        if (payGb.isEmpty()) {
            throw new BusinessException("납부 구분 기본정보가 없습니다.");
        }
        String judgeStatus = ("W_REQ".equals(requestedStatus) && "A".equals(payGb))
                ? "S_REQ" : "";

        Map<String, Object> merged = new HashMap<>();
        merged.putAll(service);
        merged.putAll(mortgage);
        merged.putAll(company);
        merged.putAll(carInfo);
        merged.put("WORK_CD", CE_ERASE_WORK_CD);
        merged.put("CAR_NO", carNo);
        merged.put("BOND_AMT", bondAmount);
        merged.put("COMPANY_ID", companyId);
        merged.put("ASSOCIATION_ID", text(user.getASSOCIATION_ID()));
        merged.put("BRANCH_ID", text(user.getBRANCH_ID()));
        merged.put("SANGSA_ID", text(user.getSANGSA_ID()));
        merged.put("MEMBER_ID", text(user.getLOGIN_ID()));
        merged.put("GOVT_ID", text(workCp.get("GOVT_ID")));
        merged.put("PROC_ST", requestedStatus);
        merged.put("JUDGE_ST", judgeStatus);
        merged.put("PAY_GB", payGb);
        merged.put("REG_NO", text(company.get("COMPANY_NO")));
        merged.put("BIZ_NO", text(company.get("BIZ_NO")));
        merged.put("COMPANY_NM", text(company.get("COMPANY_NM")));
        merged.putIfAbsent("MORT_NM", text(carInfo.get("MORT_NM")));
        merged.putIfAbsent("WONBU_ST", "");
        merged.putIfAbsent("PAY_ST", "N");
        merged.putIfAbsent("PAY_DT", null);
        merged.putIfAbsent("VBANK_CD", "");
        merged.putIfAbsent("VBANK_NO", "");
        merged.putIfAbsent("T_VBANK_GB", "");
        merged.putIfAbsent("T_VBANK_ID", "");
        merged.putIfAbsent("LINK_ID", "");
        merged.putIfAbsent("RETURN_TX", "");
        merged.put("AUTO_YN", "N");

        List<Map<String, Object>> payments = calculateCePayments(
                carNo, bondAmount, workCp, tax, mortgage, list(request.get("payments")));
        merged.put("TOTAL_AMT", payments.stream()
                .filter(row -> !("MON".equals(upper(mortgage.get("PAY_TP")))
                        && "FEE".equals(upper(row.get("PAY_KD")))))
                .mapToLong(row -> longValue(row.get("PAY_AMT"))).sum());

        String serviceId = text(service.get("SERVICE_ID"));
        if (serviceId.isEmpty()) {
            serviceId = "M041-" + LocalDate.now().format(DateTimeFormatter.ofPattern("yyMMdd"))
                    + "-" + constructEquipMapper.nextCeMortErsSequence();
            merged.put("SERVICE_ID", serviceId);
            constructEquipMapper.insertCeMortErsService(merged);
            constructEquipMapper.insertCeMortErsMortgage(merged);
            constructEquipMapper.insertCeMortErsCarInfo(merged);
        } else {
            serviceAccessGuard.requireAccess(user, serviceId, ServiceAction.UPDATE_SERVICE);
            Map<String, Object> existing = constructEquipMapper.getCeMortErsService(serviceId);
            requireCeEraseService(existing);
            String current = upper(existing.get("PROC_ST"));
            if ("W_REQ".equals(requestedStatus)
                    && !List.of("SAV", "INPUT", "C_REQ").contains(current)) {
                throw new BusinessException("이미 처리 중인 신청입니다.", 409);
            }
            merged.put("SERVICE_ID", serviceId);
            constructEquipMapper.updateCeMortErsService(merged);
            constructEquipMapper.updateCeMortErsMortgage(merged);
            constructEquipMapper.updateCeMortErsCarInfo(merged);
            constructEquipMapper.deleteCeMortErsPayments(serviceId);
        }

        for (Map<String, Object> payment : payments) {
            Map<String, Object> row = new HashMap<>(payment);
            row.put("SERVICE_ID", serviceId);
            row.put("MEMBER_ID", text(user.getLOGIN_ID()));
            constructEquipMapper.insertCeMortErsPayment(row);
        }

        if ("W_REQ".equals(requestedStatus)) {
            List<Map<String, Object>> duplicates = constructEquipMapper.getCeMortErsDuplicates(
                    Map.of("CAR_NO", carNo, "EULBU_NO", text(carInfo.get("EULBU_NO")),
                            "SERVICE_ID", serviceId, "COMPANY_ID", companyId));
            boolean allowDuplicate = Boolean.TRUE.equals(request.get("allowDuplicate"));
            if (!duplicates.isEmpty() && !allowDuplicate) {
                throw new BusinessException("동일 차량번호와 을부번호의 신청이 있습니다.", 409);
            }
            if ("B".equals(payGb) && "B".equals(upper(mortgage.get("PAY_ME")))) {
                Map<String, Object> vbank = new HashMap<>();
                vbank.put("pInput", serviceId);
                vbank.put("pReturn", "");
                constructEquipMapper.processCeMortErsVBank(vbank);
                String vbankResult = text(vbank.get("pReturn"));
                if (vbankResult.isEmpty() || "FAIL".equalsIgnoreCase(vbankResult)) {
                    throw new BusinessException("가상계좌 생성에 실패했습니다.");
                }
            }
            Map<String, Object> link = buildCeLinkRequest(merged, serviceId, "건기말소신청");
            JsonNode response = commonService.linkServer(link);
            assertLinkSuccess(response, "관청서버와 통신 중 오류가 발생하였습니다.");
        }
        return getCeMortErsDetail(serviceId, user);
    }

    private Map<String, Object> processGovernmentJudge(
            Map<String, Object> requestedService,
            Map<String, Object> request,
            UserDto user) {
        String serviceId = text(requestedService.get("SERVICE_ID"));
        serviceAccessGuard.requireAccess(user, serviceId, ServiceAction.CHANGE_STATUS);
        Map<String, Object> existing = constructEquipMapper.getCeMortErsService(serviceId);
        requireCeEraseService(existing);

        String judgeStatus = upper(requestedService.get("JUDGE_ST"));
        if (!List.of("RET", "S_REQ", "J_REQ").contains(judgeStatus)) {
            throw new BusinessException("반려 또는 심사 대상 상태만 저장할 수 있습니다.");
        }
        String electronicNo = digits(request.get("EPAY_NO"));
        String govtId = upper(existing.get("GOVT_ID"));
        Map<String, Object> update = new HashMap<>();
        update.put("SERVICE_ID", serviceId);
        update.put("MEMBER_ID", text(user.getLOGIN_ID()));
        update.put("RETURN_TX", text(requestedService.get("RETURN_TX")));

        if ("RET".equals(judgeStatus)) {
            update.put("PROC_ST", "RET");
            update.put("JUDGE_ST", "RET");
        } else if ("S_REQ".equals(judgeStatus)) {
            if (!"HAMYA".equals(govtId) && electronicNo.length() < 7) {
                throw new BusinessException("전자납부번호를 입력해 주세요.");
            }
            update.put("PROC_ST", "S_END");
            update.put("JUDGE_ST", "S_END");
        } else {
            if ("HAMYA".equals(govtId)
                    && "E".equals(upper(existing.get("IMPO_YN")))
                    && electronicNo.length() != 19) {
                throw new BusinessException("19자리 전자납부번호를 입력해 주세요.");
            }
            update.put("PROC_ST", "J_REQ");
            update.put("JUDGE_ST", "J_REQ");
            update.put("IMPO_YN", "D");
        }
        constructEquipMapper.updateCeMortErsService(update);

        if (!electronicNo.isEmpty()) {
            List<Map<String, Object>> payments = constructEquipMapper.getCeMortErsPayments(serviceId);
            constructEquipMapper.deleteCeMortErsPayments(serviceId);
            for (Map<String, Object> payment : payments) {
                Map<String, Object> row = new HashMap<>(payment);
                if ("REGIS".equals(upper(row.get("PAY_KD")))) {
                    row.put("VBANK_NO", electronicNo);
                }
                row.put("SERVICE_ID", serviceId);
                row.put("MEMBER_ID", text(user.getLOGIN_ID()));
                constructEquipMapper.insertCeMortErsPayment(row);
            }
        }

        if ("S_END".equals(update.get("PROC_ST"))) {
            Map<String, Object> merged = new HashMap<>();
            merged.putAll(existing);
            merged.putAll(nullToMap(mortgageEraseMapper.getMortgageEraseCompany(
                    text(existing.get("COMPANY_ID")))));
            merged.putAll(nullToMap(constructEquipMapper.getCeMortErsMortgage(serviceId)));
            merged.putAll(nullToMap(constructEquipMapper.getCeMortErsCarInfo(serviceId)));
            merged.putAll(update);
            JsonNode response = commonService.linkServer(
                    buildCeLinkRequest(merged, serviceId, "건기말소심사완료"));
            assertLinkSuccess(response, "관청 심사완료 연계에 실패했습니다.");
        }
        return getCeMortErsDetail(serviceId, user);
    }

    @Transactional
    public void deleteCeMortErs(Map<String, Object> request, UserDto user) {
        String serviceId = text(request.get("SERVICE_ID"));
        serviceAccessGuard.requireAccess(user, serviceId, ServiceAction.CANCEL);
        Map<String, Object> existing = constructEquipMapper.getCeMortErsService(serviceId);
        requireCeEraseService(existing);
        String status = upper(existing.get("PROC_ST"));
        if (!upper(user.getMEMBER_GB()).startsWith("U")
                && List.of("S_REQ", "S_END", "J_REQ", "J_END", "END", "RET", "REQ", "W_REQ")
                        .contains(status)) {
            throw new BusinessException("현재 상태에서는 삭제할 수 없습니다.");
        }
        constructEquipMapper.updateCeMortErsService(Map.of(
                "SERVICE_ID", serviceId,
                "PROC_ST", "DEL",
                "JUDGE_ST", "DEL",
                "MEMBER_ID", text(user.getLOGIN_ID())));
    }

    public int sendCeMortErsSms(Map<String, Object> request, UserDto user) {
        String serviceId = text(request.get("SERVICE_ID"));
        serviceAccessGuard.requireAccess(user, serviceId, ServiceAction.UPDATE_SERVICE);
        Map<String, Object> existing = constructEquipMapper.getCeMortErsService(serviceId);
        requireCeEraseService(existing);
        String phone = digits(request.get("PAY_HP_NO"));
        if (phone.length() != 11) {
            throw new BusinessException("휴대폰번호를 정확히 입력해 주세요.");
        }
        Map<String, Object> sms = new HashMap<>(request);
        sms.put("PAY_HP_NO", phone);
        sms.put("MEMBER_ID", text(user.getLOGIN_ID()));
        constructEquipMapper.updateCeMortErsSmsInfo(sms);
        sms.put("MSG_TYPE", "3");
        sms.put("SUBJECT", "건설기계 저당말소 입금안내");
        return commonService.sendSms(sms);
    }

    public void updateCeMortErsInfo(Map<String, Object> request, UserDto user) {
        if (!upper(user.getMEMBER_GB()).startsWith("U")) {
            throw new BusinessException("건설기계 정보 변경 권한이 없습니다.", 403);
        }
        String serviceId = text(request.get("SERVICE_ID"));
        serviceAccessGuard.requireAccess(user, serviceId, ServiceAction.UPDATE_SERVICE);
        Map<String, Object> existing = constructEquipMapper.getCeMortErsService(serviceId);
        requireCeEraseService(existing);

        String table = upper(request.get("TABLE"));
        String field = upper(request.get("FIELD"));
        boolean allowed = ("TR_CE_INFO".equals(table) && "READ_YN".equals(field))
                || ("TR_CE_INFO_DT".equals(table) && "REG_GB".equals(field));
        if (!allowed || text(request.get("VALUE")).isEmpty()) {
            throw new BusinessException("변경 항목 또는 값을 확인해 주세요.");
        }
        Map<String, Object> link = new LinkedHashMap<>();
        link.put("SERVICE_ID", serviceId);
        link.put("TABLE", table);
        link.put("FIELD", field);
        link.put("VALUE", text(request.get("VALUE")));
        link.put("GOVT_ID", text(existing.get("GOVT_ID")));
        if ("TR_CE_INFO_DT".equals(table)) {
            link.put("EULBU_NO", text(request.get("EULBU_NO")));
        }
        link.put("SID", "건기정보업데이트");
        JsonNode response = commonService.linkServer(link);
        assertLinkSuccess(response, "건설기계 정보 변경에 실패했습니다.");
    }

    private List<Map<String, Object>> calculateCePayments(
            String carNo,
            long bondAmount,
            Map<String, Object> workCp,
            Map<String, Object> tax,
            Map<String, Object> mortgage,
            List<Map<String, Object>> previous) {
        long fee = longValue(workCp.get("FEE"));
        long stamp = calculateTax("STAMP", bondAmount, tax);
        String machineType = carNo.startsWith("0") && carNo.length() >= 3
                ? carNo.substring(1, 3)
                : carNo.length() >= 4 ? carNo.substring(2, 4) : "";
        long registration = List.of("06", "14").contains(machineType) ? 10000L : 12000L;

        Map<String, Map<String, Object>> oldByKind = new HashMap<>();
        for (Map<String, Object> row : previous) {
            oldByKind.put(upper(row.get("PAY_KD")), row);
        }
        List<Map<String, Object>> result = new ArrayList<>();
        result.add(paymentRow("FEE", fee, text(workCp.get("PAYMENT_OP")), oldByKind.get("FEE")));
        result.add(paymentRow("REGIS", registration, "Y", oldByKind.get("REGIS")));
        result.add(paymentRow("STAMP", stamp, "Y", oldByKind.get("STAMP")));
        mortgage.put("TOTAL_AMT", result.stream()
                .filter(row -> !("MON".equals(upper(mortgage.get("PAY_TP")))
                        && "FEE".equals(row.get("PAY_KD"))))
                .mapToLong(row -> longValue(row.get("PAY_AMT"))).sum());
        return result;
    }

    private Map<String, Object> paymentRow(
            String kind, long amount, String operation, Map<String, Object> previous) {
        Map<String, Object> row = previous == null ? new HashMap<>() : new HashMap<>(previous);
        row.put("PAY_KD", kind);
        row.put("PAY_AMT", amount);
        row.put("PAY_OP", operation);
        row.putIfAbsent("PAY_ST", "N");
        row.putIfAbsent("VBANK_CD", "");
        row.putIfAbsent("VBANK_NO", "");
        row.putIfAbsent("PAY_DT", null);
        row.putIfAbsent("T_VBANK_GB", "");
        row.putIfAbsent("T_VBANK_ID", "");
        return row;
    }

    private long calculateTax(String kind, long bondAmount, Map<String, Object> tax) {
        BigDecimal minimum = decimal(tax.get(kind + "_AMT"));
        BigDecimal result = minimum;
        if ((kind + "_PER").equalsIgnoreCase(text(tax.get(kind + "_BASE")))) {
            result = BigDecimal.valueOf(bondAmount).multiply(decimal(tax.get(kind + "_PER")));
            if (result.compareTo(minimum) < 0) result = minimum;
        }
        return result.divide(BigDecimal.TEN, 0, RoundingMode.FLOOR)
                .multiply(BigDecimal.TEN).longValue();
    }

    private Map<String, Object> buildCeLinkRequest(
            Map<String, Object> source, String serviceId, String sid) {
        Map<String, Object> link = new LinkedHashMap<>();
        for (String field : CE_LINK_FIELDS) {
            Object value = "SERVICE_ID".equals(field) ? serviceId : source.get(field);
            link.put(field, Objects.toString(value, ""));
        }
        link.put("WORK_CD", CE_ERASE_WORK_CD);
        link.put("SID", sid);
        return link;
    }

    private void assertLinkSuccess(JsonNode response, String fallbackMessage) {
        if (response == null || !"0".equals(response.path("errorCode").asText())) {
            throw new BusinessException(fallbackMessage, 502);
        }
        JsonNode returnMessage = response.path("returnMSG");
        if ("-1".equals(returnMessage.path("code").asText())) {
            throw new BusinessException(returnMessage.path("message").asText(fallbackMessage), 502);
        }
    }

    private String joinCompanyHistory(List<Map<String, Object>> history, String column) {
        StringBuilder value = new StringBuilder();
        for (Map<String, Object> row : history) {
            value.append(text(row.get(column))).append('/');
        }
        return value.toString();
    }

    private void requireCeEraseService(Map<String, Object> service) {
        if (service == null || service.isEmpty()
                || !CE_ERASE_WORK_CD.equals(text(service.get("WORK_CD")))) {
            throw new BusinessException("건설기계 말소 신청 정보를 찾을 수 없습니다.", 404);
        }
    }

    private String normalizeCeCarNo(Object value) {
        return Objects.toString(value, "").replaceAll("\\s", "").toUpperCase(Locale.ROOT);
    }

    private void validateCeCarNo(String carNo) {
        if (carNo.length() < 7 || carNo.length() > 16
                || !carNo.matches("^[0-9A-Z가-힣-]+$")) {
            throw new BusinessException("건설기계 등록번호를 7~16자리로 입력해 주세요.");
        }
    }

    private String zeroToBlank(Object value) {
        String text = text(value).replace(",", "");
        return text.isEmpty() || "0".equals(text) ? "" : text;
    }

    private BigDecimal decimal(Object value) {
        try {
            return new BigDecimal(text(value).replace(",", ""));
        } catch (Exception exception) {
            return BigDecimal.ZERO;
        }
    }

    private long longValue(Object value) {
        return decimal(value).longValue();
    }

    private String digits(Object value) {
        return Objects.toString(value, "").replaceAll("[^0-9]", "");
    }

    private String upper(Object value) {
        return text(value).toUpperCase(Locale.ROOT);
    }

    private String text(Object value) {
        return Objects.toString(value, "").trim();
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> map(Object value) {
        return value instanceof Map<?, ?> ? new HashMap<>((Map<String, Object>) value) : new HashMap<>();
    }

    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> list(Object value) {
        return value instanceof List<?> ? (List<Map<String, Object>>) value : new ArrayList<>();
    }

    private Map<String, Object> nullToMap(Map<String, Object> value) {
        return value == null ? new HashMap<>() : value;
    }
}
