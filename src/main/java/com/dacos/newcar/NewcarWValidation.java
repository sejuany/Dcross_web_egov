package com.dacos.newcar;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import com.dacos.common.BusinessException;

/** W 화면의 신청 조건은 브라우저 검사와 별개로 서버에서도 확인한다. */
final class NewcarWValidation {
    private NewcarWValidation() {}
    private static final Set<String> GRADE_TARGETS = Set.of("01", "02", "03", "04", "05", "14");
    static String text(Map<String, Object> row, String key) { return Objects.toString(row.get(key), "").trim(); }
    private static void require(Map<String, Object> row, String... keys) {
        for (String key : keys) if (text(row, key).isEmpty()) fail("필수 입력값을 확인해 주세요. (" + key + ")");
    }
    static void fail(String message) { throw new BusinessException(message, 400); }
    private static boolean email(String value) { return value.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+"); }
    private static String digits(Map<String, Object> row, String key) { return text(row, key).replaceAll("\\D", ""); }
    private static void registration(Map<String, Object> row, String gb, String reg, String biz) {
        registration(row, gb, reg, biz, true, true);
    }
    private static void registration(Map<String, Object> row, String gb, String reg, String biz,
            boolean requireRegistrationNo, boolean requireBusinessNo) {
        require(row, gb);
        if (requireRegistrationNo) require(row, reg);
        if (!Set.of("B", "C", "R", "F").contains(text(row, gb))) fail("등록구분을 확인해 주세요.");
        if (!text(row, reg).isEmpty() && digits(row, reg).length() != ("C".equals(text(row, gb)) ? 10 : 13)) fail("등록번호 자릿수를 확인해 주세요.");
        if ("B".equals(text(row, gb)) && (requireBusinessNo || !text(row, biz).isEmpty())
                && digits(row, biz).length() != 10) fail("사업자번호 10자리를 확인해 주세요.");
    }
    private static void phone(Map<String, Object> row, String key) {
        if (!digits(row, key).matches("[0-9]{9,11}")) fail("전화번호를 확인해 주세요. (" + key + ")");
    }
    private static void validateRegistrationDate(String date) {
        try { LocalDate.parse(date); }
        catch (DateTimeParseException e) { fail("등록예정일자를 확인해 주세요."); }
    }
    /** WB001 화면 표시와 관계없이 기존 업무코드 조합을 서버에서 확인한다. WB002에는 적용하지 않는다. */
    static void validatePurchaseType(Map<String, Object> car) {
        String task = text(car, "TASK_CD");
        String proc = text(car, "PROC_CD");
        if (!("NORML".equals(task) && "I".equals(proc))
                && !("LEASE".equals(task) && Set.of("I", "C").contains(proc))) {
            fail("구입 조건과 리스구분을 확인해 주세요.");
        }
    }

    /** 한성 첨부 팝업의 attachPolicy.js 및 attachDoc.js에 맞춰 신청에 필요한 파일 코드를 정한다. */
    static Set<String> requiredAttachmentCodes(Map<String, Object> car, Map<String, Object> owner) {
        Set<String> required = new HashSet<>();
        String task = text(car, "TASK_CD");
        boolean userLease = "LEASE".equals(task) && "C".equals(text(car, "PROC_CD"));
        if (userLease) required.add("LEASE_AGREEMENT");
        if (("NORML".equals(task) || userLease) && "F".equals(text(car, "REG_GB"))) required.add("FOREIGN_ID");

        LocalDate today = LocalDate.now(ZoneId.of("Asia/Seoul"));
        boolean primaryMinor = isMinor(digits(car, "REG_NO"), today);
        boolean jointMinor = isMinor(digits(owner, "DEBTOR_REG_NO"), today);
        String ratio = text(car, "RATIO_NO");
        Set<String> individualTypes = Set.of("R", "F");
        boolean needsMinorDocs = (primaryMinor && individualTypes.contains(text(car, "REG_GB")))
                || (jointMinor && individualTypes.contains(text(owner, "DEBTOR_GB"))
                    && !ratio.isEmpty() && number(car, "RATIO_NO").compareTo(BigDecimal.valueOf(100)) != 0);

        String target = text(car, "NTAX_TRGET_CD");
        String grade = text(car, "NTAX_TRGET_GR_CD");
        boolean representative = "REPRE".equals(text(car, "NTAX_WHO"));
        boolean joint = "UNION".equals(text(car, "NTAX_WHO"));
        boolean minorDisability = "04".equals(target) && ((representative && primaryMinor) || (joint && jointMinor));
        if (needsMinorDocs || minorDisability) {
            required.addAll(List.of("MINOR_AGREEMENT", "GUARDIAN_CERT", "GUARDIAN_ID", "FAMILY_CERT", "BASIC_CERT"));
        }
        if (minorDisability || (joint && Set.of("01", "02", "03", "04", "05", "14").contains(target))) {
            required.addAll(List.of("FAMILY_CERT", "RESIDENT_CERT"));
        }
        if (representative || joint) {
            switch (target) {
                case "01", "14" -> required.add("PATRIOT_CERT");
                case "02" -> required.add("DEMOCRACY_CERT");
                case "03" -> required.add("AGENT_ORANGE_TARGET_CERT");
                case "04", "05" -> required.add("DISABILITY_CERT");
                case "06", "15" -> required.addAll(List.of("FAMILY_CERT", "RESIDENT_CERT"));
                default -> { }
            }
            if ("05".equals(target) && "05".equals(grade)) required.add("DISABILITY_LEVEL_CERT");
            if ("13".equals(target) && representative) required.addAll(List.of("UNIQUE_NUMBER_CERT", "OFFICIAL_VEHICLE_APPROVAL"));
        }
        boolean needsSign = switch (target) {
            case "01", "02", "03", "06", "09", "12", "13", "14", "15" -> true;
            case "04" -> !Set.of("4", "5", "6", "05").contains(grade);
            case "05" -> !Set.of("5", "6", "05").contains(grade);
            default -> false;
        };
        if (needsSign) required.add("SIGN");
        return required;
    }

    private static boolean isMinor(String number, LocalDate today) {
        if (number.length() < 6) return false;
        int year = Integer.parseInt(number.substring(0, 2));
        int age = today.getYear() - (year <= today.getYear() % 100 ? 2000 + year : 1900 + year);
        int month = Integer.parseInt(number.substring(2, 4));
        int day = Integer.parseInt(number.substring(4, 6));
        if (today.getMonthValue() < month || (today.getMonthValue() == month && today.getDayOfMonth() < day)) age--;
        return age < 19;
    }
    static BigDecimal number(Map<String, Object> row, String key) {
        try { return new BigDecimal(text(row, key).replace(",", "")); }
        catch (NumberFormatException e) { fail("숫자 입력값을 확인해 주세요. (" + key + ")"); return BigDecimal.ZERO; }
    }
    static void validate(Map<String, Object> service, Map<String, Object> car, Map<String, Object> detach,
            List<Map<String, Object>> owners, Map<String, Object> tax, boolean application) {
        // 기존 호출자(WB002 포함)의 단일 이메일 검증은 그대로 유지한다.
        validate(service, car, detach, owners, tax, application, false);
    }
    static void validate(Map<String, Object> service, Map<String, Object> car, Map<String, Object> detach,
            List<Map<String, Object>> owners, Map<String, Object> tax, boolean application, boolean twoRegistrationEmails) {
        // 기존 호출자(WB002 포함)는 종전처럼 배송지 필수 검사를 유지한다.
        validate(service, car, detach, owners, tax, application, twoRegistrationEmails, true);
    }
    static void validate(Map<String, Object> service, Map<String, Object> car, Map<String, Object> detach,
            List<Map<String, Object>> owners, Map<String, Object> tax, boolean application, boolean twoRegistrationEmails,
            boolean deliveryAddressRequired) {
        validate(service, car, detach, owners, tax, application, twoRegistrationEmails, deliveryAddressRequired, false);
    }
    static void validate(Map<String, Object> service, Map<String, Object> car, Map<String, Object> detach,
            List<Map<String, Object>> owners, Map<String, Object> tax, boolean application, boolean twoRegistrationEmails,
            boolean deliveryAddressRequired, boolean wb001Validation) {
        // 한성은 접수번호가 만들어지는 첫 저장에서 등록예정일자도 확인한다.
        if (wb001Validation && !application) {
            require(service, "LINK_ID");
            if (text(service, "SERVICE_ID").isEmpty()) {
                String registrationDate = text(car, "REGIST_DATE");
                if (registrationDate.isEmpty()) fail("등록예정일자를 입력해 주세요.");
                validateRegistrationDate(registrationDate);
            }
        }
        if ((!wb001Validation || application) && !text(car, "CARID_NO").matches("[A-Z0-9]{17}")) fail("차대번호 17자리를 확인해 주세요.");
        validateRegistrationMail(text(car, "CARP_MAIL"), twoRegistrationEmails);
        if (text(car, "MEMO_TX").length() > 2000) fail("메모는 2000자 이내로 입력해 주세요.");
        if (!application) return;
        if (wb001Validation && !Objects.toString(car.get("FOM_NM"), "").matches("[0-9]{6}")) fail("NST는 숫자 6자리로 입력해 주세요.");
        // WB001 전용 호출에서만 계약자 분리를 허용한다. 이메일 정책이나 WB002의 기존 검증과 분리한다.
        boolean normalLease = wb001Validation && "LEASE".equals(text(car, "TASK_CD")) && "I".equals(text(car, "PROC_CD"));
        boolean userLease = wb001Validation && "LEASE".equals(text(car, "TASK_CD")) && "C".equals(text(car, "PROC_CD"));
        require(service, "LINK_ID");
        require(detach, "HOLE_YN", "SEAL_YN");
        if (!wb001Validation) require(detach, "CUSTOMER_NM");
        require(car, "TASK_CD", "REGIST_DATE", "NUMPLATE_GB", "BUY_AMT", "RATIO_NO",
                "BASE_ADDRESS", "NTAX_TRGET_CD", "CARD_YN", "BOND_DC", "PAY_NM",
                "PAY_HP_NO", "RT_BANK_CD", "RETURN_NO", "RETURN_NM");
        // 현금·할부와 이용자명의 리스는 대표소유자명만 먼저 받고 등록번호와 주소는 제작증으로 보완할 수 있다.
        boolean requireOwner = !wb001Validation || normalLease;
        if (normalLease && text(car, "BASE_BRANCH_ID").isEmpty()) fail("리스사를 선택해 주세요.");
        if (requireOwner) require(car, "OWNER_NM", "ADDRESS");
        else if (text(car, "OWNER_NM").isBlank()) fail("대표소유자명을 입력해 주세요.");
        require(car, "MPHONE_NO");
        // WB001은 서버에서 조회한 지점의 등기 사용 여부가 Y인 경우에만 배송지를 요구한다.
        if (deliveryAddressRequired) require(car, "CARP_ADDRESS");
        if (!Set.of("NORML", "LEASE").contains(text(car, "TASK_CD"))) fail("업무구분을 확인해 주세요.");
        if (number(car, "BUY_AMT").signum() <= 0 || number(car, "BUY_AMT").scale() > 0) fail("공급가액은 0보다 큰 정수여야 합니다.");
        validateRegistrationDate(text(car, "REGIST_DATE"));
        if (!Set.of("Y", "N").contains(text(car, "CARD_YN"))) fail("카드납부 여부를 확인해 주세요.");
        registration(car, "REG_GB", "REG_NO", "BIZ_NO", requireOwner, !userLease);
        phone(car, "MPHONE_NO");
        phone(car, "PAY_HP_NO");
        BigDecimal ratio = number(car, "RATIO_NO");
        if (ratio.signum() <= 0 || ratio.compareTo(BigDecimal.valueOf(100)) > 0) fail("대표소유자 비율을 확인해 주세요.");
        BigDecimal total = ratio;
        if (normalLease) {
            // TR_OWNERINFO 첫 행은 일반 리스 계약자이므로 지분율 없이 신원·휴대폰을 검증한다.
            // 명의자인 리스사의 법인정보와 주소는 위에서 TR_NEWCAR 기준으로 별도 검증한다.
            if (owners.isEmpty()) fail("리스 계약자 정보를 입력해 주세요.");
            Map<String, Object> contractor = owners.get(0);
            require(contractor, "DEBTOR_NM", "DEBTOR_TEL_NO");
            registration(contractor, "DEBTOR_GB", "DEBTOR_REG_NO", "DEBTOR_BIZ_NO", true, false);
            phone(contractor, "DEBTOR_TEL_NO");
        }
        if (userLease) {
            // 이용자명의의 첫 행은 리스사다. 대표소유자 연락처·주소는 차량 정보에서 별도로 검사한다.
            require(car, "BASE_BRANCH_ID", "IMSIGV_DT");
            if (owners.isEmpty()) fail("리스사 정보를 입력해 주세요.");
            Map<String, Object> leaseCompany = owners.get(0);
            require(leaseCompany, "DEBTOR_NM", "DEBTOR_TEL_NO");
            registration(leaseCompany, "DEBTOR_GB", "DEBTOR_REG_NO", "DEBTOR_BIZ_NO");
            phone(leaseCompany, "DEBTOR_TEL_NO");
        }
        for (int i = 0; i < owners.size(); i++) {
            // 리스 계약자와 이용자명의 리스사는 지분 합산에서 제외한다.
            if (normalLease || userLease) break;
            Map<String, Object> owner = owners.get(i);
            boolean active = !text(owner, "DEBTOR_NM").isEmpty()
                    || (!text(owner, "DEBTOR_RATIO").isEmpty() && number(owner, "DEBTOR_RATIO").signum() > 0);
            if (i == 0 && ratio.compareTo(BigDecimal.valueOf(100)) < 0) active = true;
            if (!active) continue;
            require(owner, "DEBTOR_NM", "DEBTOR_TEL_NO", "DEBTOR_RATIO");
            registration(owner, "DEBTOR_GB", "DEBTOR_REG_NO", "DEBTOR_BIZ_NO");
            phone(owner, "DEBTOR_TEL_NO");
            BigDecimal share = number(owner, "DEBTOR_RATIO");
            if (share.signum() <= 0 || ratio.compareTo(BigDecimal.valueOf(100)) == 0) fail("공동소유자 비율을 확인해 주세요.");
            total = total.add(share);
        }
        if (total.compareTo(BigDecimal.valueOf(100)) != 0) fail("대표·공동소유자 비율 합계는 100%이어야 합니다.");
        if (GRADE_TARGETS.contains(text(car, "NTAX_TRGET_CD"))
                && (text(car, "NTAX_TRGET_GR_CD").isEmpty() || "0".equals(text(car, "NTAX_TRGET_GR_CD")))) fail("비과세대상등급을 선택해 주세요.");
        if (!"00".equals(text(car, "NTAX_TRGET_CD"))) require(car, "NTAX_WHO");
        if (wb001Validation) validateRequiredTaxReceipt(tax);
        else validateTaxReceipt(tax);
    }

    static void validateRegistrationMail(String mail, boolean twoRegistrationEmails) {
        if (twoRegistrationEmails) {
            // WB001만 CARP_MAIL='이메일1,이메일2'를 허용한다. -1은 빈 첫/끝 항목을 보존한다.
            String[] emails = mail.split(",", -1);
            if (mail.length() > 50) fail("등록증 이메일은 구분자 포함 50자 이내로 입력해 주세요.");
            if (emails.length > 2 || ",".equals(mail)) fail("등록증 이메일 주소를 확인해 주세요.");
            for (String address : emails) {
                if (!address.isEmpty() && !email(address)) fail("등록증 이메일 주소를 확인해 주세요.");
            }
        } else if (mail.length() > 50 || (!mail.isEmpty() && !email(mail))) fail("등록증 이메일 주소를 확인해 주세요.");
    }

    static void validateRequiredTaxReceipt(Map<String, Object> tax) {
        if (tax == null || text(tax, "GUBUN").isEmpty()) fail("수수료 증빙 종류를 선택해 주세요.");
        validateTaxReceipt(tax);
    }

    static void validateTaxReceipt(Map<String, Object> tax) {
        String type = text(tax, "GUBUN");
        if ("TAX".equals(type)) {
            require(tax, "REG_NO", "COMPANY_NM", "NAME", "ADDR", "BUSINESS_TYPE", "INDUSTRY_TYPE", "MAIL1");
            if (digits(tax, "REG_NO").length() != 10 || !email(text(tax, "MAIL1"))
                    || (!text(tax, "MAIL2").isEmpty() && !email(text(tax, "MAIL2")))) fail("세금계산서 사업자번호·이메일을 확인해 주세요.");
        } else if ("CASH".equals(type)) {
            if (!text(tax, "REG_NO").isEmpty()) {
                if (digits(tax, "REG_NO").length() != 10) fail("현금영수증 사업자번호를 확인해 주세요.");
            } else phone(tax, "PHONE_NO");
        } else if (!type.isEmpty()) fail("증빙 종류를 확인해 주세요.");
    }
}
