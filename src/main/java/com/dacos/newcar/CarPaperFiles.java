package com.dacos.newcar;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Path;

import javax.imageio.IIOImage;
import javax.imageio.ImageIO;
import javax.imageio.ImageTypeSpecifier;
import javax.imageio.ImageWriteParam;
import javax.imageio.plugins.tiff.BaselineTIFFTagSet;
import javax.imageio.plugins.tiff.TIFFDirectory;
import javax.imageio.plugins.tiff.TIFFField;
import javax.imageio.plugins.tiff.TIFFTag;
import javax.imageio.stream.MemoryCacheImageOutputStream;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.rendering.PDFRenderer;

/** 등록증 다운로드와 자동메일에서 같은 파일 경로 규칙을 사용한다. */
public final class CarPaperFiles {
    private CarPaperFiles() {}

    public static Path resolve(String serverIp, String date, String carNo) {
        if (date == null || !date.matches("[0-9]{6}") || carNo == null
                || !carNo.matches("[가-힣A-Za-z0-9 -]+")) {
            throw new IllegalArgumentException("등록증_경로정보_오류");
        }
        Path base = Path.of("10.109.111.40".equals(serverIp)
                ? "/web/updownfiles/pdf/Carpaper" : "D:/pdf/Carpaper");
        return base.resolve(date).resolve(carNo + ".pdf");
    }

    static byte[] toTiff(Path pdf) throws IOException {
        final int dpi = 300;
        var bytes = new ByteArrayOutputStream();
        var writer = ImageIO.getImageWritersByFormatName("TIFF").next();
        try (var document = Loader.loadPDF(pdf.toFile());
                var output = new MemoryCacheImageOutputStream(bytes)) {
            if (document.getNumberOfPages() == 0) throw new IOException("등록증에 페이지가 없습니다.");
            var renderer = new PDFRenderer(document);
            renderer.setSubsamplingAllowed(true);
            writer.setOutput(output);
            var params = writer.getDefaultWriteParam();
            params.setCompressionMode(ImageWriteParam.MODE_EXPLICIT);
            params.setCompressionType("LZW");
            writer.prepareWriteSequence(null);
            for (int i = 0; i < document.getNumberOfPages(); i++) {
                var image = renderer.renderImageWithDPI(i, dpi);
                var metadata = writer.getDefaultImageMetadata(new ImageTypeSpecifier(image), params);
                var directory = TIFFDirectory.createFromMetadata(metadata);
                var tags = BaselineTIFFTagSet.getInstance();
                directory.addTIFFField(new TIFFField(tags.getTag(BaselineTIFFTagSet.TAG_RESOLUTION_UNIT),
                        BaselineTIFFTagSet.RESOLUTION_UNIT_INCH));
                for (int tag : new int[] { BaselineTIFFTagSet.TAG_X_RESOLUTION, BaselineTIFFTagSet.TAG_Y_RESOLUTION }) {
                    directory.addTIFFField(new TIFFField(tags.getTag(tag), TIFFTag.TIFF_RATIONAL, 1, new long[][] {{dpi, 1}}));
                }
                writer.writeToSequence(new IIOImage(image, null, directory.getAsMetadata()), params);
            }
            writer.endWriteSequence();
        } finally {
            writer.dispose();
        }
        return bytes.toByteArray();
    }
}
