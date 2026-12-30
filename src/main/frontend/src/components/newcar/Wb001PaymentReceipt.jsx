import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import html2pdf from 'html2pdf.js/dist/html2pdf.min.js';
import { useAuth } from "../../context/AuthContext";
import { getUserCompanyId } from "../../wa/auth/waRouting";
import Wb001ReceiptContent from "./Wb001ReceiptContent";
import "../../wa/styles/WaReceipt.css";

// 폴스타와 같은 상태부터 납부영수증을 열 수 있다.
const RECEIPT_ALLOWED_PROC_ST = new Set(["J_REQ", "J_ING", "J_END", "J_WTX", "END"]);

export const isWb001ReceiptReady = (service) =>
    service?.COMPANY_ID === "WB001" && Boolean(service.SERVICE_ID)
    && RECEIPT_ALLOWED_PROC_ST.has(String(service.PROC_ST || "").trim().toUpperCase());

const fetchJson = async (url, signal) => {
	const response = await fetch(url, { signal });

	if (!response.ok) {
		throw new Error(`영수증 조회에 실패했습니다. (${response.status})`);
	}

	return response.json();
};

const Wb001PaymentReceipt = () => {
	const { serviceId } = useParams();
	const { user } = useAuth();
	const isWb001 = getUserCompanyId(user) === "WB001";
	const [receiptData, setReceiptData] = useState(null);
	const [bondInfo, setBondInfo] = useState({});
	const [bankCodes, setBankCodes] = useState([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState("");
	useEffect(() => {
		const controller = new AbortController();

		const loadReceipt = async () => {
			if (!isWb001) {
				setError("한성자동차 담당자만 조회할 수 있습니다.");
				setLoading(false);
				return;
			}
			if (!serviceId) {
				setError("접수번호가 없습니다.");
				setLoading(false);
				return;
			}

			setLoading(true);
			setError("");

			try {
				const encodedServiceId = encodeURIComponent(serviceId);
				const [detailResult, bondResult, bankCodeResult] =
					await Promise.allSettled([
						fetchJson(
							`/api/newcar/detail/${encodedServiceId}`,
							controller.signal,
						),

						fetchJson(
							`/api/newcar/bond-info/${encodedServiceId}`,
							controller.signal,
						),

						fetchJson("/api/codes/BANK", controller.signal),
					]);

				if (detailResult.status === "rejected") {
					throw detailResult.reason;
				}

				const detailResponse = detailResult.value;

				if (!detailResponse.success || !detailResponse.data) {
					throw new Error(detailResponse.message || "영수증 정보가 없습니다.");
				}

				// 새 창 주소를 직접 열어도 회사와 출력 가능 상태를 확인한다.
				if (!isWb001ReceiptReady(detailResponse.data.dsService)) {
					setError("취득세 부과 및 채권처리 후 영수증 확인이 가능합니다.");
					return;
				}
				setReceiptData(detailResponse.data);

				if (
					bondResult.status === "fulfilled" &&
					bondResult.value.success !== false
				) {
					setBondInfo(bondResult.value.data || {});
				} else {
					setBondInfo({});

					console.error(
						"채권정보 조회 실패",
						bondResult.reason || bondResult.value?.message,
					);
				}

				if (
					bankCodeResult.status === "fulfilled" &&
					bankCodeResult.value.success !== false
				) {
					setBankCodes(
						Array.isArray(bankCodeResult.value.codes)
							? bankCodeResult.value.codes
							: [],
					);
				} else {
					setBankCodes([]);
				}
			} catch (loadError) {
				if (loadError.name !== "AbortError") {
					console.error("채권 영수증 조회 실패", loadError);

					setError(loadError.message || "영수증 정보를 불러오지 못했습니다.");
				}
			} finally {
				if (!controller.signal.aborted) {
					setLoading(false);
				}
			}
		};

		loadReceipt();

		return () => controller.abort();
	}, [serviceId, isWb001]);

	const handleDownloadPdf = async () => {
		const element = document.querySelector(".wa-payment-receipt-pdf");

		if (!element) {
			return;
		}

		const dsService = receiptData?.dsService || {};
		const dsNewCar = receiptData?.dsNewCar || {};
		const worker = html2pdf()
			.set({
				margin: [5, 5, 5, 5],

				filename: `${dsNewCar.CAR_NO || dsNewCar.REQ_CAR_NO || dsService.SERVICE_ID
					}_납부영수증.pdf`,

				image: {
					type: "jpeg",
					quality: 0.98,
				},

				html2canvas: {
					scale: 2,
					useCORS: true,
				},

				jsPDF: {
					unit: "mm",
					format: "a4",
					orientation: "portrait",
				},
			})
			.from(element)
			.toCanvas()
			.then(function fitReceiptToSinglePage() {
				const sourceCanvas = this.prop.canvas;

				const pageRatio = this.prop.pageSize?.inner?.ratio || 287 / 200;

				const singlePageHeight = Math.floor(sourceCanvas.width * pageRatio);

				if (sourceCanvas.height <= singlePageHeight) {
					return;
				}

				const fittedCanvas = document.createElement("canvas");

				const context = fittedCanvas.getContext("2d");

				const scale = singlePageHeight / sourceCanvas.height;

				const fittedWidth = Math.floor(sourceCanvas.width * scale);

				const offsetX = Math.floor((sourceCanvas.width - fittedWidth) / 2);

				fittedCanvas.width = sourceCanvas.width;

				fittedCanvas.height = singlePageHeight;

				context.fillStyle = "#fff";

				context.fillRect(0, 0, fittedCanvas.width, fittedCanvas.height);

				context.drawImage(
					sourceCanvas,
					0,
					0,
					sourceCanvas.width,
					sourceCanvas.height,
					offsetX,
					0,
					fittedWidth,
					singlePageHeight,
				);

				this.prop.canvas = fittedCanvas;
			});

		await worker.toPdf().save();
	};

	const handlePrint = () => window.print();

	if (loading || error || !receiptData) {
		return (
			<div className="wa-payment-receipt-wrapper">
				<div
					className={
						`wa-payment-receipt-page ` +
						`wa-payment-receipt-status ` +
						`${error ? "wa-payment-receipt-status-error" : ""}`
					}
				>
					{error ||
						(loading
							? "영수증 정보를 불러오는 중입니다."
							: "영수증 정보가 없습니다.")}
				</div>
			</div>
		);
	}

	return (
		<div className="wa-payment-receipt-wrapper">
			<Wb001ReceiptContent
				receiptData={receiptData}
				bondInfo={bondInfo}
				bankCodes={bankCodes}
				showActions
				onDownloadPdf={handleDownloadPdf}
				onPrint={handlePrint}
			/>
		</div>
	);
};

export default Wb001PaymentReceipt;
