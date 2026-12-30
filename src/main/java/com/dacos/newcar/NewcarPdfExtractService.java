package com.dacos.newcar;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.file.StandardOpenOption;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.dacos.auth.dto.UserDto;
import com.dacos.common.BusinessException;

@Service
public class NewcarPdfExtractService {

    private final NewcarOcrService ocr;

    public NewcarPdfExtractService(NewcarOcrService ocr) {
        this.ocr = ocr;
    }

    private static final Pattern CAR_ID_PATTERN = Pattern.compile("[A-Z0-9][A-Z0-9-]{8,24}");
    private static final Pattern MONEY_PATTERN = Pattern.compile("([0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)\\s*원");
    private static final Pattern REG_NO_PATTERN = Pattern.compile("\\d{6}-?\\d{6,7}|\\d{6}-?\\d{7}");
    private static final Pattern KOREAN_DATE_PATTERN = Pattern.compile("(\\d{4})\\s*년\\s*(\\d{1,2})\\s*월\\s*(\\d{1,2})\\s*일");
    private static final Pattern ROAD_ADDRESS_PATTERN = Pattern.compile("^(.*?(?:로|길)\\s*\\d+(?:-\\d+)?)(?:\\s+(.*))?$");
    private static final Pattern POST_NO_PATTERN = Pattern.compile("\\s+(\\d{5})$");
    private static final DateTimeFormatter DATE_PATH_FORMAT = DateTimeFormatter.BASIC_ISO_DATE;

    @Value("${newcar.pdf-upload-dir:./uploads/newcar-production-certificates}")
    private String pdfUploadDir;

    public Map<String, Object> extractProductionCertificate(MultipartFile file) throws IOException {
        boolean image = validateCertificateFile(file);

        return extractCertificate(file.getBytes(), image, file.getOriginalFilename());
    }

    public boolean isImageUploadEnabled() {
        return ocr.isImageUploadEnabled();
    }

    private Map<String, Object> extractCertificate(byte[] pdfBytes, boolean image, String fileName) throws IOException {
        if (image) {
            // 파일명이나 브라우저 MIME만 신뢰하지 않고 실제 헤더와 이미지 디코딩도 검사한다.
            boolean png = pdfBytes.length >= 8 && java.util.Arrays.equals(java.util.Arrays.copyOf(pdfBytes, 8),
                    new byte[]{(byte) 137, 80, 78, 71, 13, 10, 26, 10});
            boolean jpeg = pdfBytes.length >= 3 && pdfBytes[0] == (byte) 255 && pdfBytes[1] == (byte) 216 && pdfBytes[2] == (byte) 255;
            if (!(fileName.toLowerCase(java.util.Locale.ROOT).endsWith(".png") ? png : jpeg)) {
                throw new BusinessException("파일 확장자와 실제 이미지 형식이 다릅니다.", 400);
            }
            Map<String, Object> data = ocr.recognizeImage(pdfBytes);
            data.put("owners", extractOwners(splitLines(data.get("rawText").toString())));
            return data;
        }
        try (PDDocument document = Loader.loadPDF(pdfBytes)) {
            PDFTextStripper stripper = new PDFTextStripper();
            stripper.setSortByPosition(true);
            String rawText = stripper.getText(document);
            if (!rawText.isBlank()) return extractData(rawText, splitLines(rawText));
            if (pdfBytes.length > 10 * 1024 * 1024) throw new BusinessException("제작증 PDF는 10MB 이내로 올려 주세요.", 400);
            Map<String, Object> data = ocr.recognize(document);
            data.put("owners", extractOwners(splitLines(data.get("rawText").toString())));
            return data;
        }
    }

    public List<Map<String, Object>> extractAndSaveProductionCertificates(MultipartFile[] files, UserDto user) {
        if (files == null || files.length == 0) {
            throw new BusinessException("PDF 파일을 선택해 주세요.", 400);
        }

        List<Map<String, Object>> results = new ArrayList<>();

        for (int i = 0; i < files.length; i++) {
            MultipartFile file = files[i];
            Map<String, Object> item = new HashMap<>();
            item.put("index", i + 1);
            item.put("originalFileName", file != null ? file.getOriginalFilename() : "");

            try {
                boolean image = validateCertificateFile(file);

                byte[] pdfBytes = file.getBytes();
                item.putAll(extractCertificate(pdfBytes, image, file.getOriginalFilename()));
                item.putAll(saveCertificateFile(file, pdfBytes, user));
                item.put("success", true);
            } catch (BusinessException e) {
                item.put("success", false);
                item.put("message", e.getMessage());
            } catch (Exception e) {
                item.put("success", false);
                item.put("message", "처리 중 오류가 발생하였습니다");
            }

            results.add(item);
        }

        return results;
    }

    private Map<String, Object> extractData(String rawText, List<String> lines) {
        Map<String, Object> data = new HashMap<>();
        data.put("carIdNo", extractCarIdNo(lines));
        data.put("carName", extractCarName(lines));
        data.put("supplyAmount", extractSupplyAmount(lines));
        data.put("ownerName", extractOwnerName(lines));
        data.put("ownerRegNo", extractOwnerRegNo(lines));
        data.put("ownerAddress", extractOwnerAddress(lines));
        data.put("owners", extractOwners(lines));
        data.put("firstTransferDate", extractDateAfterLabel(lines, "최초양도연월일"));
        data.put("manufactureDate", extractDateAfterLabel(lines, "제작연월일"));
        data.put("rawText", rawText);

        return data;
    }

    private Map<String, Object> saveCertificateFile(MultipartFile file, byte[] pdfBytes, UserDto user) throws IOException {
        String datePath = LocalDate.now().format(DATE_PATH_FORMAT);
        Path baseDir = Paths.get(pdfUploadDir).toAbsolutePath().normalize();
        Path targetDir = baseDir.resolve(datePath).normalize();

        if (!targetDir.startsWith(baseDir)) {
            throw new BusinessException("PDF 저장 경로가 올바르지 않습니다.", 500);
        }

        Files.createDirectories(targetDir);

        String originalFileName = sanitizeFileName(file.getOriginalFilename());
        String storedFileName = UUID.randomUUID() + "_" + originalFileName;
        Path targetFile = targetDir.resolve(storedFileName).normalize();

        if (!targetFile.startsWith(targetDir)) {
            throw new BusinessException("PDF 파일명이 올바르지 않습니다.", 400);
        }

        boolean created = false;
        try (var output = Files.newOutputStream(targetFile, StandardOpenOption.CREATE_NEW)) {
            created = true;
            output.write(pdfBytes);
        } catch (IOException failure) {
            if (created) {
                try { Files.deleteIfExists(targetFile); }
                catch (IOException cleanup) { failure.addSuppressed(cleanup); }
            }
            throw failure;
        }

        String storedPath = "newcar-production-certificates/" + datePath + "/" + storedFileName;
        Map<String, Object> result = new HashMap<>();
        result.put("storedFileName", storedFileName);
        result.put("storedPath", storedPath);
        result.put("storedBy", user != null ? user.getLOGIN_ID() : "");

        return result;
    }

    private String sanitizeFileName(String originalFileName) {
        String fileName = originalFileName == null || originalFileName.isBlank()
                ? "production-certificate.pdf"
                : Paths.get(originalFileName).getFileName().toString();

        fileName = fileName.replaceAll("[\\\\/:*?\"<>|]", "_").trim();

        if (!fileName.toLowerCase().endsWith(".pdf")
                && !(isImageUploadEnabled() && fileName.toLowerCase(java.util.Locale.ROOT).matches(".*\\.(jpe?g|png)$"))) {
            fileName = fileName + ".pdf";
        }

        return fileName.isBlank() ? "production-certificate.pdf" : fileName;
    }

    private boolean validateCertificateFile(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new BusinessException("PDF 파일을 선택해 주세요.", 400);
        }

        String originalFilename = file.getOriginalFilename();
        String contentType = file.getContentType();
        boolean image = originalFilename != null && originalFilename.toLowerCase(java.util.Locale.ROOT).matches(".*\\.(jpe?g|png)$");
        if (image) {
            if (!isImageUploadEnabled()) throw new BusinessException("PDF 파일만 업로드할 수 있습니다.", 400);
            if (file.getSize() > 10 * 1024 * 1024) throw new BusinessException("제작증 이미지는 10MB 이내로 올려 주세요.", 400);
            return true;
        }

        boolean pdfByName = originalFilename != null && originalFilename.toLowerCase().endsWith(".pdf");
        boolean pdfByContentType = contentType != null && contentType.toLowerCase().contains("pdf");

        if (!pdfByName && !pdfByContentType) {
            throw new BusinessException("PDF 파일만 업로드할 수 있습니다.", 400);
        }
        return false;
    }

    private List<String> splitLines(String rawText) {
        List<String> lines = new ArrayList<>();

        if (rawText == null || rawText.isBlank()) {
            return lines;
        }

        for (String line : rawText.split("\\R")) {
            String normalized = normalizeText(line);
            if (!normalized.isBlank()) {
                lines.add(normalized);
            }
        }

        return lines;
    }

    private String extractCarIdNo(List<String> lines) {
        for (int i = 0; i < lines.size(); i++) {
            String line = lines.get(i);

            if (!compact(line).contains("차대번호")) {
                continue;
            }

            String afterLabelMatched = findCarId(onlyCarIdChars(removeBeforeLabel(line, "차대번호")));
            if (!afterLabelMatched.isBlank()) {
                return afterLabelMatched;
            }

            String candidate = onlyCarIdChars(removeAfterLabel(line, "차대번호"));

            if (i > 0 && candidate.length() < 17) {
                candidate = onlyCarIdChars(lines.get(i - 1)) + candidate;
            }

            String matched = findCarId(candidate);
            if (!matched.isBlank()) {
                return matched;
            }
        }

        return findCarId(onlyCarIdChars(String.join("", lines)));
    }

    private String extractCarName(List<String> lines) {
        for (int i = 0; i < lines.size(); i++) {
            String line = lines.get(i);

            if (!compact(line).contains("차명")) {
                continue;
            }

            String value = line;
            value = value.replaceFirst(".*차\\s*명\\s*\\(?\\s*형\\s*식\\s*\\)?\\s*", "");
            value = value.replaceFirst("\\s*연\\s*식.*", "");
            value = normalizeText(value);

            String subName = extractCarNameSuffix(lines, i + 1);
            if (!subName.isBlank()) {
                value = normalizeText(value + " " + subName);
            }

            return value;
        }

        return "";
    }

    private String extractCarNameSuffix(List<String> lines, int startIndex) {
        for (int i = startIndex; i < Math.min(lines.size(), startIndex + 3); i++) {
            String line = normalizeText(lines.get(i));
            String compact = compact(line);

            if (compact.startsWith("의")) {
                return normalizeText(line.replaceFirst("^의\\s*", ""));
            }

            if (line.matches("^[A-Z][A-Z0-9\\s\\-]{2,}$")) {
                return line;
            }
        }

        return "";
    }

    private String extractSupplyAmount(List<String> lines) {
        int supplyLabelIndex = findLineIndex(lines, "공급가액");

        if (supplyLabelIndex >= 0) {
            for (int i = supplyLabelIndex; i < Math.min(lines.size(), supplyLabelIndex + 4); i++) {
                String amount = findMoney(lines.get(i));
                if (!amount.isBlank()) {
                    return amount;
                }
            }
        }

        for (String line : lines) {
            String amount = findMoney(line);
            if (!amount.isBlank()) {
                return amount;
            }
        }

        return "";
    }

    private String extractOwnerName(List<String> lines) {
        int ownerHeaderIndex = findLineIndex(lines, "성명");

        if (ownerHeaderIndex < 0) {
            return "";
        }

        String ownerInline = lines.get(ownerHeaderIndex).replaceFirst(".*성\\s*명\\s*", "");
        ownerInline = ownerInline.replaceFirst("\\s*주민등록번호.*", "");
        ownerInline = ownerInline.replaceFirst("\\s*법인등록번호.*", "");
        ownerInline = normalizeText(ownerInline);

        if (!ownerInline.isBlank()) {
            return ownerInline;
        }

        for (int i = ownerHeaderIndex + 1; i < Math.min(lines.size(), ownerHeaderIndex + 4); i++) {
            String line = lines.get(i);
            String compact = compact(line);

            if (compact.contains("명칭") || compact.contains("법인등록번호") || compact.contains("주소")) {
                continue;
            }

            String ownerName = REG_NO_PATTERN.matcher(line).replaceAll("");
            ownerName = ownerName.replace("(명 칭)", "").replace("(명칭)", "");
            ownerName = normalizeText(ownerName);

            if (!ownerName.isBlank()) {
                return ownerName;
            }
        }

        return "";
    }

    private String extractOwnerRegNo(List<String> lines) {
        int ownerHeaderIndex = findLineIndex(lines, "성명");

        if (ownerHeaderIndex < 0) {
            return "";
        }

        for (int i = ownerHeaderIndex; i < Math.min(lines.size(), ownerHeaderIndex + 4); i++) {
            Matcher matcher = REG_NO_PATTERN.matcher(lines.get(i));
            if (matcher.find()) {
                return matcher.group();
            }
        }

        return "";
    }

    private String extractOwnerAddress(List<String> lines) {
        for (String line : lines) {
            String compact = compact(line);

            if (!compact.startsWith("주소") && !compact.contains("주소서울")) {
                continue;
            }

            String address = line.replaceFirst(".*주\\s*소\\s*", "");
            address = normalizeText(address);

            if (!address.isBlank()) {
                return address;
            }
        }

        return "";
    }

    private List<Map<String, String>> extractOwners(List<String> lines) {
        String name = extractOwnerName(lines);
        if (name.isBlank()) return List.of();
        String[] names = name.split("\\s*[,，]\\s*");
        List<String> numbers = new ArrayList<>();
        List<String> addresses = new ArrayList<>();
        int header = findLineIndex(lines, "성명");
        int addressIndex = -1;
        for (int i = header; i < lines.size(); i++) {
            if (compact(lines.get(i)).startsWith("주소")) { addressIndex = i; break; }
            Matcher matcher = REG_NO_PATTERN.matcher(lines.get(i));
            while (matcher.find()) numbers.add(matcher.group());
        }
        if (addressIndex >= 0) {
            for (int i = addressIndex; i < lines.size() && addresses.size() < names.length; i++) {
                String line = i == addressIndex ? removeBeforeLabel(lines.get(i), "주소") : lines.get(i);
                if (compact(line).contains("양수인의신규등록") || compact(line).contains("자동차관리법")) break;
                if (!line.isBlank()) addresses.add(normalizeText(line));
            }
        }
        List<Map<String, String>> owners = new ArrayList<>();
        for (int i = 0; i < names.length; i++) {
            Map<String, String> owner = new HashMap<>();
            owner.put("name", names[i].trim());
            owner.put("regNo", i < numbers.size() ? numbers.get(i) : "");
            String address = i < addresses.size() ? addresses.get(i) : "";
            Matcher postal = POST_NO_PATTERN.matcher(address);
            if (postal.find() && ROAD_ADDRESS_PATTERN.matcher(address.substring(0, postal.start()).trim()).matches()) {
                owner.put("postNo", postal.group(1));
                address = address.substring(0, postal.start()).trim();
            }
            Matcher road = ROAD_ADDRESS_PATTERN.matcher(address);
            if (road.matches()) {
                owner.put("address", road.group(1));
                owner.put("addressDetail", road.group(2) == null ? "" : road.group(2));
            } else owner.put("address", address);
            owners.add(owner);
        }
        return owners;
    }

    private String extractDateAfterLabel(List<String> lines, String label) {
        int lineIndex = findLineIndex(lines, label);

        if (lineIndex < 0) {
            return "";
        }

        for (int i = lineIndex; i < Math.min(lines.size(), lineIndex + 3); i++) {
            String searchText = i == lineIndex ? removeBeforeLabel(lines.get(i), label) : lines.get(i);
            String date = findKoreanDate(searchText);

            if (!date.isBlank()) {
                return date;
            }
        }

        return "";
    }

    private String findKoreanDate(String value) {
        Matcher matcher = KOREAN_DATE_PATTERN.matcher(value);

        if (!matcher.find()) {
            return "";
        }

        int month = Integer.parseInt(matcher.group(2));
        int day = Integer.parseInt(matcher.group(3));

        return matcher.group(1) + String.format("%02d%02d", month, day);
    }

    private int findLineIndex(List<String> lines, String label) {
        String compactLabel = compact(label);

        for (int i = 0; i < lines.size(); i++) {
            if (compact(lines.get(i)).contains(compactLabel)) {
                return i;
            }
        }

        return -1;
    }

    private String findCarId(String value) {
        Matcher matcher = CAR_ID_PATTERN.matcher(value);

        while (matcher.find()) {
            String candidate = matcher.group();
            if (candidate.replace("-", "").length() >= 10) {
                return candidate;
            }
        }

        return "";
    }

    private String findMoney(String value) {
        Matcher matcher = MONEY_PATTERN.matcher(value);
        return matcher.find() ? matcher.group(1) : "";
    }

    private String removeAfterLabel(String line, String label) {
        String compactLabel = compact(label);
        String compactLine = compact(line);
        int compactLabelIndex = compactLine.indexOf(compactLabel);

        if (compactLabelIndex < 0) {
            return line;
        }

        StringBuilder result = new StringBuilder();
        int compactCursor = 0;

        for (int i = 0; i < line.length(); i++) {
            char ch = line.charAt(i);
            if (!Character.isWhitespace(ch)) {
                if (compactCursor >= compactLabelIndex) {
                    break;
                }
                compactCursor++;
            }
            result.append(ch);
        }

        return result.toString();
    }

    private String removeBeforeLabel(String line, String label) {
        String compactLabel = compact(label);
        String compactLine = compact(line);
        int compactLabelIndex = compactLine.indexOf(compactLabel);

        if (compactLabelIndex < 0) {
            return "";
        }

        StringBuilder result = new StringBuilder();
        int compactCursor = 0;
        boolean append = false;

        for (int i = 0; i < line.length(); i++) {
            char ch = line.charAt(i);

            if (!Character.isWhitespace(ch)) {
                if (compactCursor >= compactLabelIndex + compactLabel.length()) {
                    append = true;
                }
                compactCursor++;
            }

            if (append) {
                result.append(ch);
            }
        }

        return result.toString();
    }

    private String onlyCarIdChars(String value) {
        return value == null ? "" : value.toUpperCase().replaceAll("[^A-Z0-9-]", "");
    }

    private String compact(String value) {
        return value == null ? "" : value.replaceAll("\\s+", "");
    }

    private String normalizeText(String value) {
        return value == null ? "" : value.replace('\u00A0', ' ').replaceAll("\\s+", " ").trim();
    }
}
