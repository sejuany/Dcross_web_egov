package com.dacos.newcar;

import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import javax.imageio.ImageIO;

import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.rendering.ImageType;
import org.apache.pdfbox.rendering.PDFRenderer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.dacos.common.BusinessException;
import com.dacos.config.NewcarOcrProperties;

/** 한성 양식 제작증의 로컬 Python OCR 호출. 원문과 응답은 로그에 남기지 않는다. */
@Service
public class NewcarOcrService {
    private static final Logger logger = LoggerFactory.getLogger(NewcarOcrService.class);
    private static final long MAX_PIXELS = 4_000_000;
    private final NewcarOcrProperties properties;
    private final ObjectMapper objectMapper;

    public NewcarOcrService(NewcarOcrProperties properties, ObjectMapper objectMapper) {
        this.properties = properties;
        this.objectMapper = objectMapper;
    }

    public void requireAvailable() {
        if (!properties.isEnabled()) throw new BusinessException("스캔 제작증 읽기가 활성화되지 않았습니다.", 503);
        URI uri;
        try { uri = URI.create(properties.getUrl()); }
        catch (IllegalArgumentException e) { throw new BusinessException("OCR 연결 설정을 확인해 주세요.", 503); }
        if (!"http".equals(uri.getScheme()) || !"127.0.0.1".equals(uri.getHost())
                || uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null
                || !List.of("", "/").contains(Objects.toString(uri.getPath(), ""))
                || uri.getPort() < 1 || uri.getPort() > 65535
                || properties.getToken() == null || !properties.getToken().matches("[A-Za-z0-9_-]{32,128}")
                || properties.getTimeout() == null || properties.getTimeout().isNegative() || properties.getTimeout().isZero()
                || properties.getConnectTimeout() == null || properties.getConnectTimeout().isNegative() || properties.getConnectTimeout().isZero()) {
            throw new BusinessException("OCR 연결 설정을 확인해 주세요.", 503);
        }
    }

    public boolean isImageUploadEnabled() {
        return properties.isImageUploadEnabled();
    }

    public Map<String, Object> recognizeImage(byte[] bytes) throws IOException {
        if (!isImageUploadEnabled()) throw new BusinessException("PDF 파일만 업로드할 수 있습니다.", 400);
        requireAvailable();
        if (bytes.length > 10 * 1024 * 1024) throw new BusinessException("제작증 이미지는 10MB 이내로 올려 주세요.", 400);
        try (var input = new javax.imageio.stream.MemoryCacheImageInputStream(new java.io.ByteArrayInputStream(bytes))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) throw new BusinessException("올바른 JPG 또는 PNG 이미지를 선택해 주세요.", 400);
            var reader = readers.next();
            try {
                reader.setInput(input, true, true);
                if (!List.of("JPEG", "PNG").contains(reader.getFormatName().toUpperCase(java.util.Locale.ROOT))) {
                    throw new BusinessException("JPG 또는 PNG 이미지만 사용할 수 있습니다.", 400);
                }
                int width = reader.getWidth(0), height = reader.getHeight(0);
                if (width <= 0 || height <= 0 || width > 4000 || height > 4000 || (long) width * height > MAX_PIXELS) {
                    throw new BusinessException("제작증 이미지는 가로·세로 4000px, 총 400만 픽셀 이내로 올려 주세요.", 400);
                }
                var image = reader.read(0);
                try { return recognize(image); }
                finally { image.flush(); }
            } finally { reader.dispose(); }
        }
    }

    public Map<String, Object> recognize(PDDocument document) throws IOException {
        requireAvailable();
        if (document.getNumberOfPages() != 1) throw new BusinessException("스캔 제작증은 한성 양식 1페이지 PDF만 사용할 수 있습니다.", 400);
        var box = document.getPage(0).getCropBox();
        double width = box.getWidth() * 2d, height = box.getHeight() * 2d;
        if (!Double.isFinite(width * height) || width <= 0 || height <= 0 || width > 4000 || height > 4000 || width * height > MAX_PIXELS) {
            throw new BusinessException("제작증 페이지 크기가 지원 범위를 초과합니다.", 400);
        }
        var image = new PDFRenderer(document).renderImageWithDPI(0, 144, ImageType.RGB);
        try { return recognize(image); }
        finally { image.flush(); }
    }

    private Map<String, Object> recognize(BufferedImage image) throws IOException {
        byte[] png;
        try (var output = new ByteArrayOutputStream(); var imageOutput = new javax.imageio.stream.MemoryCacheImageOutputStream(output)) {
            if (!ImageIO.write(image, "png", imageOutput)) throw new IOException("PNG encoder unavailable");
            imageOutput.flush();
            png = output.toByteArray();
        }
        if (png.length > 5 * 1024 * 1024) throw new BusinessException("제작증 이미지 크기가 지원 범위를 초과합니다.", 400);
        long start = System.nanoTime();
        try (HttpClient client = HttpClient.newBuilder().connectTimeout(properties.getConnectTimeout()).build()) {
            HttpRequest request = HttpRequest.newBuilder(URI.create(properties.getUrl().replaceAll("/$", "") + "/recognize"))
                    .timeout(properties.getTimeout()).header("Content-Type", "image/png")
                    .header("X-OCR-Token", properties.getToken()).POST(HttpRequest.BodyPublishers.ofByteArray(png)).build();
            // HttpRequest의 제한은 본문 수신을 보장하지 않아 전체 Future에도 기한을 둔다.
            var pending = client.sendAsync(request, HttpResponse.BodyHandlers.ofByteArray());
            HttpResponse<byte[]> response;
            try {
                response = pending.get(properties.getTimeout().toMillis(), java.util.concurrent.TimeUnit.MILLISECONDS);
            } catch (java.util.concurrent.TimeoutException | java.util.concurrent.ExecutionException e) {
                pending.cancel(true);
                client.shutdownNow();
                logger.warn("[NewcarOCR] unavailable elapsedMs={}", (System.nanoTime() - start) / 1_000_000);
                throw new BusinessException("OCR 연결 또는 처리 시간을 확인해 주세요.", 503);
            } catch (InterruptedException e) {
                pending.cancel(true);
                client.shutdownNow();
                Thread.currentThread().interrupt();
                throw new BusinessException("제작증 인식이 중단되었습니다.", 503);
            }
            if (response.statusCode() == 422) throw new UnreadableCertificate();
            if (response.statusCode() != 200) throw new BusinessException("OCR을 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.", 503);
            byte[] json = response.body();
            if (json.length > 65536) throw new BusinessException("OCR 응답을 확인하지 못했습니다.", 502);
            Map<String, Object> result = normalize(objectMapper.readValue(json, new TypeReference<Map<String, Object>>() {}));
            logger.info("[NewcarOCR] success elapsedMs={}", (System.nanoTime() - start) / 1_000_000);
            return result;
        } catch (IOException e) {
            logger.warn("[NewcarOCR] unavailable elapsedMs={}", (System.nanoTime() - start) / 1_000_000);
            throw new BusinessException("OCR 연결 또는 처리 시간을 확인해 주세요.", 503);
        }
    }

    // 파일 검증 실패나 서버 장애와 OCR 인식 실패를 구분한다.
    static class UnreadableCertificate extends BusinessException {
        UnreadableCertificate() {
            super("한성 제작증 양식과 인식 결과를 확인해 주세요. 지원하지 않는 문서는 담당자에게 문의해 주세요.", 400);
        }
    }

    static Map<String, Object> normalize(Map<String, Object> source) {
        Map<String, Object> data = new HashMap<>();
        for (String key : List.of("carIdNo", "carName", "supplyAmount", "ownerName", "ownerRegNo", "ownerAddress", "manufactureDate", "firstTransferDate")) {
            if (!(source.get(key) instanceof String value) || value.isBlank() || value.length() > 500 || value.contains("\n") || value.contains("\r")) {
                throw new BusinessException("제작증 필수 항목을 인식하지 못했습니다.", 400);
            }
            data.put(key, value.trim());
        }
        if (!data.get("carIdNo").toString().matches("[A-HJ-NPR-Z0-9]{17}")
                || !data.get("supplyAmount").toString().matches("[1-9][0-9]{0,11}")
                || !data.get("ownerRegNo").toString().matches("[0-9]{13}")
                || data.get("ownerName").toString().matches(".*[,，].*")) {
            throw new BusinessException("제작증 차대번호·금액·등록번호를 확인해 주세요.", 400);
        }
        for (String key : List.of("manufactureDate", "firstTransferDate")) {
            try {
                String value = data.get(key).toString();
                if (!value.matches("[0-9]{8}")) throw new DateTimeParseException("Invalid date", "", 0);
                LocalDate.parse(value, java.time.format.DateTimeFormatter.BASIC_ISO_DATE);
            } catch (DateTimeParseException e) { throw new BusinessException("제작증 날짜를 확인해 주세요.", 400); }
        }
        // 기존 주소 분리 규칙을 재사용하도록 실제 인식값으로 줄을 구성한다.
        data.put("rawText", "차대번호 " + data.get("carIdNo") + "\n차명(형식) " + data.get("carName")
                + "\n공급가액 " + data.get("supplyAmount") + "원\n성명 " + data.get("ownerName")
                + "\n" + data.get("ownerRegNo") + "\n주소 " + data.get("ownerAddress"));
        return data;
    }
}
