import React, { useEffect, useState } from 'react';
import axios from 'axios';

const NumplateDisplayHistory = ({ serviceId }) => {
	const [history, setHistory] = useState({ loading: true, error: '', rows: [] });

	useEffect(() => {
		let active = true;
		setHistory({ loading: true, error: '', rows: [] });
		if (!serviceId) {
			setHistory({ loading: false, error: '', rows: [] });
			return;
		}
		axios.get('/api/newcar/numplate-selection/display-history', { params: { serviceId } })
			.then(({ data }) => {
				if (active) setHistory({ loading: false, error: '', rows: Array.isArray(data?.list) ? data.list : [] });
			})
			.catch(error => {
				if (active) setHistory({ loading: false, error: error.response?.data?.message || '표시내역을 불러오지 못했습니다.', rows: [] });
			});
		return () => { active = false; };
	}, [serviceId]);

	if (history.loading) return <div className="wa-numplate-history-state">표시내역을 불러오는 중입니다.</div>;
	if (history.error) return <div className="wa-numplate-history-state error" role="alert">{history.error}</div>;

	return (
		<div className="wa-numplate-history-table-wrap" role="tabpanel" aria-label="표시내역">
			<table className="wa-numplate-history-table">
				<thead>
					<tr><th scope="col">번호판 번호</th><th scope="col">현재 상태</th></tr>
				</thead>
				<tbody>
					{history.rows.length > 0 ? history.rows.map((row, index) => (
						<tr key={index}>
							<td>{row.CAR_NO}</td>
							<td><span className="wa-numplate-event-badge">{row.USE_NM}</span></td>
						</tr>
					)) : (
						<tr><td colSpan={2} className="wa-numplate-history-empty">조회된 표시내역이 없습니다.</td></tr>
					)}
				</tbody>
			</table>
		</div>
	);
};

export default NumplateDisplayHistory;
