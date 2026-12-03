package com.dacos.attach;

import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;

import com.twelvemonkeys.imageio.metadata.exif.EXIFReader;
import com.twelvemonkeys.imageio.metadata.jpeg.JPEGSegmentUtil;
import com.twelvemonkeys.imageio.metadata.tiff.TIFF;

final class AttachImageThumbnail {
    private static final int MAX_EDGE = 480;
    private static final int SMALL_IMAGE_BYTES = 64 * 1024;

    private AttachImageThumbnail() {}

    static byte[] create(byte[] original) {
        if (original.length <= SMALL_IMAGE_BYTES) return original;
        try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(original))) {
            var readers = ImageIO.getImageReaders(input);
            if (!readers.hasNext()) return original;
            var reader = readers.next();
            try {
                int orientation = "JPEG".equalsIgnoreCase(reader.getFormatName()) ? jpegOrientation(input) : 1;
                if ("GIF".equalsIgnoreCase(reader.getFormatName())) return original;
                input.seek(0);
                reader.setInput(input, true, true);
                int width = reader.getWidth(0);
                int height = reader.getHeight(0);
                if (width < 1 || height < 1 || (long) width * height > 50_000_000L) return original;

                // 디코딩 단계부터 픽셀을 줄여 원본 크기의 래스터를 메모리에 할당하지 않는다.
                int step = Math.max(1, Math.max(width, height) / MAX_EDGE);
                var readParam = reader.getDefaultReadParam();
                readParam.setSourceSubsampling(step, step, 0, 0);
                boolean[] warned = {false};
                reader.addIIOReadWarningListener((source, warning) -> warned[0] = true);
                BufferedImage source = reader.read(0, readParam);
                if (source == null || warned[0]) return original;
                var output = new ByteArrayOutputStream();
                if (!ImageIO.write(resize(source, orientation), "jpeg", output) || output.size() >= original.length) {
                    return original;
                }
                return output.toByteArray();
            } finally {
                reader.dispose();
            }
        } catch (IOException | RuntimeException exception) {
            // 기존 형식의 사진도 확대와 원본 조회에 사용할 수 있도록 변환 실패 시 원본을 반환한다.
            return original;
        }
    }

    private static int jpegOrientation(MemoryCacheImageInputStream input) throws IOException {
        for (var segment : JPEGSegmentUtil.readSegments(input, 0xffe1, "Exif")) {
            try (var data = segment.data()) {
                // Exif 식별자의 두 번째 NUL을 건너뛴 지점이 TIFF 데이터의 시작이다.
                if (data.read() != 0) continue;
                try (var exif = new MemoryCacheImageInputStream(data)) {
                    var entry = new EXIFReader().read(exif).getEntryById(TIFF.TAG_ORIENTATION);
                    if (entry != null && entry.getValue() instanceof Number orientation) {
                        return orientation.intValue();
                    }
                }
            }
        }
        return 1;
    }

    private static BufferedImage resize(BufferedImage source, int orientation) {
        int width = source.getWidth();
        int height = source.getHeight();
        boolean swapsAxes = orientation >= 5 && orientation <= 8;
        int orientedWidth = swapsAxes ? height : width;
        int orientedHeight = swapsAxes ? width : height;
        double scale = Math.min(1, (double) MAX_EDGE / Math.max(orientedWidth, orientedHeight));
        int targetWidth = Math.max(1, (int) Math.round(orientedWidth * scale));
        int targetHeight = Math.max(1, (int) Math.round(orientedHeight * scale));
        var preview = new BufferedImage(targetWidth, targetHeight, BufferedImage.TYPE_INT_RGB);
        var transform = AffineTransform.getScaleInstance(
                (double) targetWidth / orientedWidth, (double) targetHeight / orientedHeight);
        // 원본 JPEG의 EXIF 방향을 픽셀에 적용해 목록과 원본 확대의 방향을 일치시킨다.
        transform.concatenate(switch (orientation) {
            case 2 -> new AffineTransform(-1, 0, 0, 1, width, 0);
            case 3 -> new AffineTransform(-1, 0, 0, -1, width, height);
            case 4 -> new AffineTransform(1, 0, 0, -1, 0, height);
            case 5 -> new AffineTransform(0, 1, 1, 0, 0, 0);
            case 6 -> new AffineTransform(0, 1, -1, 0, height, 0);
            case 7 -> new AffineTransform(0, -1, -1, 0, height, width);
            case 8 -> new AffineTransform(0, -1, 1, 0, 0, width);
            default -> new AffineTransform();
        });
        var graphics = preview.createGraphics();
        try {
            graphics.setColor(Color.WHITE);
            graphics.fillRect(0, 0, targetWidth, targetHeight);
            graphics.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BILINEAR);
            graphics.drawImage(source, transform, null);
        } finally {
            graphics.dispose();
        }
        return preview;
    }
}
