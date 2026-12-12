"""Streaming observatory with compact controls and progressive disclosure."""
from datetime import datetime, timedelta, timezone
from html import escape
import pandas as pd
import streamlit as st
from m5 import charts, stream_charts
from m5.ingestion_status import read_status
from m5.stream_data import DIMENSIONS, SCOPES, SCOPE_LABELS, fetch_windows, stream_catalog, summarize_windows


def display_time(value):
    if not value:
        return 'Chưa có thông tin'
    try:
        parsed = value if isinstance(value, datetime) else datetime.fromisoformat(value.replace('Z', '+00:00'))
        return parsed.astimezone(timezone.utc).strftime('%d/%m · %H:%M:%S UTC')
    except (ValueError, TypeError, AttributeError):
        return 'Chưa xác định'


def show_ingestion_status(source=None, pipeline=None):
    status = read_status()
    if not status or status['source'] != 'aviationstack' or (source and source != status['source']):
        st.caption('Chưa có trạng thái thu thập API cho nguồn này.')
        return
    if pipeline and status.get('target_pipeline') and pipeline != status['target_pipeline']:
        st.caption('Thông tin phiên thu thập bên dưới thuộc pipeline: ' + status['target_pipeline'])
    names = {'starting': 'Đang khởi động', 'polling': 'Đang lấy API / gửi Kafka',
             'waiting': 'Đang đợi lần lấy tiếp', 'stopped': 'Đã dừng',
             'paused': 'Thu thập tự động tạm dừng / chờ M4', 'quota_wait': 'Đã đạt giới hạn request tháng',
             'blocked': 'Cần kiểm tra cấu hình/API'}
    name = 'Cần kiểm tra producer' if status['overdue'] else names[status['state']]
    st.markdown('**Thu thập API · ' + name + '**')
    st.caption(f"Chế độ {status.get('publish_mode', '?')} · sân bay đi {status.get('departure_iata', '?')} · chu kỳ {status.get('interval_seconds', '?')} giây")
    st.write('Lần lấy thành công: ' + display_time(status.get('last_success_at')))
    last = status.get('last_result') or {}
    st.caption(f"Nhận {last.get('returned', '—')} record · gửi {last.get('published', '—')} observation · {last.get('changed', '—')} chuyến mới/đổi thông tin.")
    budget_label = 'Request dự án theo tháng UTC' if status.get('budget_scope') == 'project_month_utc' else 'Request trong phiên'
    st.caption(f"{budget_label}: {status.get('requests_used', 0)}/{status.get('session_request_budget', '?')} · còn {status.get('requests_remaining', '?')}. Đây không phải số dư quota tài khoản.")
    if status.get('next_poll_at'):
        st.caption('Lần tiếp theo: ' + display_time(status['next_poll_at']))
    if status.get('last_error'):
        st.warning(status['last_error'])
    if status['state'] == 'stopped':
        reasons = {'poll_limit_reached': 'Đã đạt giới hạn số lần lấy trong phiên.',
                   'session_request_budget_exhausted': 'Đã dùng hết budget request của phiên.',
                   'operator_stopped': 'Đã dừng theo yêu cầu.', 'completed': 'Phiên đã hoàn tất.'}
        st.info(reasons.get(status.get('stop_reason'), 'Producer đã dừng. Kiểm tra log để biết chi tiết.'))
    st.caption('API trả dữ liệu thành công không có nghĩa mọi chuyến vừa đổi trạng thái. Kết quả phụ thuộc filter và giới hạn trang của nguồn.')


def health_strip(source, pipeline, latest_update):
    status = read_status()
    matching = status and status['source'] == source and status.get('target_pipeline') in (None, pipeline)
    active = bool(matching and not status['overdue'] and status['state'] in ('starting', 'waiting', 'polling'))
    if matching and status['overdue']:
        text = 'Cần kiểm tra nguồn thu thập'
    elif matching and status['state'] == 'stopped':
        text = 'Phiên thu thập đã dừng'
    elif matching and status['state'] in ('paused', 'quota_wait', 'blocked'):
        text = {'paused': 'Thu thập tự động đang tạm dừng / chờ M4', 'quota_wait': 'Đã đạt giới hạn request tháng', 'blocked': 'Cần kiểm tra cấu hình/API'}[status['state']]
    elif active:
        text = 'Đang thu thập · ' + str(status.get('interval_seconds', '?')) + ' giây/lần'
    else:
        text = 'Chưa xác định trạng thái thu thập'
    label = 'AviationStack' if source == 'aviationstack' else 'Nguồn mô phỏng'
    st.markdown(f'<div class="signal-strip"><div class="signal-left"><span class="stream-dot {"recent" if active else ""}"></span>'
        f'<strong>{label}</strong><span class="signal-separator"></span><span>{escape(text)}</span></div>'
        f'<div class="signal-right"><span>Aggregate gần nhất: {display_time(latest_update)}</span>'
        '<span class="signal-separator"></span><span>UI refresh 10s</span></div></div>', unsafe_allow_html=True)


def render_streaming(db, plot, fmt):
    @st.fragment(run_every='10s')
    def panel():
        catalog = stream_catalog(db)
        available = [r for r in catalog if r['_id'].get('source') in ('aviationstack', 'simulated')
                     and isinstance(r['_id'].get('pipeline_id'), str)]
        if not available:
            st.markdown('<div class="empty-state"><div class="signal">◌</div><h3>Chờ kết nối dữ liệu</h3>'
                '<p>Các cửa sổ chuyến bay sẽ xuất hiện khi nguồn được xử lý và chuyển đến dashboard.</p></div>', unsafe_allow_html=True)
            st.info('Chưa có aggregate M4 trong database đang xem. Dữ liệu lịch sử được hiển thị độc lập ở các trang khác.')
            with st.expander('Nguồn dữ liệu & kết nối'):
                show_ingestion_status()
                st.write('Database:', db.name)
                st.code('M3 → Kafka → M4 → MongoDB → Dashboard')
            return
        with st.container(border=True, key='stream_toolbar'):
            c1, c2, c3, c4 = st.columns([1.25, 1, 1.1, .75], vertical_alignment='bottom')
            sources = sorted({r['_id']['source'] for r in available})
            with c1:
                source = st.selectbox('Nguồn dữ liệu', sources,
                    index=sources.index('aviationstack') if 'aviationstack' in sources else 0,
                    format_func=lambda item: 'AviationStack · API' if item == 'aviationstack' else 'Mô phỏng · kiểm thử', key='stream_source')
            with c2:
                span = st.selectbox('Khoảng quan sát', ['6 giờ', '24 giờ', '7 ngày', 'Tất cả đã đọc'], index=1, key='stream_span')
            pipelines = sorted({r['_id']['pipeline_id'] for r in available if r['_id']['source'] == source})
            with c4, st.popover('Thiết lập', icon=':material/tune:', width='stretch'):
                st.markdown('**Nguồn & phiên thu thập**')
                pipeline = st.selectbox('Pipeline', pipelines, key=f'stream_pipeline_{source}')
                show_ingestion_status(source, pipeline)
        records, report = fetch_windows(db, source, pipeline)
        if report['invalid']:
            st.warning(f"Đã bỏ qua {report['invalid']:,} document không hợp lệ. Kiểm tra schema/giá trị ở nguồn ghi.")
        if report['truncated']:
            st.warning('Đang hiển thị tối đa 20.000 document gần đây; đây không phải toàn bộ lịch sử stream.')
        if not records:
            st.info('Pipeline này chưa có cửa sổ hợp lệ để hiển thị.')
            return
        updates = [r['ingested_at'] for r in records if r['ingested_at'] is not None]
        health_strip(source, pipeline, max(updates) if updates else None)
        if source == 'simulated':
            st.warning('Đây là dữ liệu mô phỏng dùng kiểm thử, không phải dữ liệu AviationStack API.')
        anchor = max(r['window_end_utc'] for r in records)
        hours = {'6 giờ': 6, '24 giờ': 24, '7 ngày': 168}.get(span)
        recent_records = [r for r in records if hours is None or r['window_end_utc'] >= anchor - timedelta(hours=hours)]
        scopes = [item for item in SCOPES if any(r['scope'] == item for r in recent_records)]
        with c3:
            scope = st.selectbox('Góc nhìn', scopes, format_func=SCOPE_LABELS.get, key=f'stream_scope_{source}_{pipeline}')
        selected = [r for r in recent_records if r['scope'] == scope]
        if SCOPES[scope]:
            for col, dimension in zip(st.columns(len(SCOPES[scope])), SCOPES[scope]):
                with col:
                    choices = sorted({r[dimension] for r in selected})
                    picked = st.multiselect({'carrier': 'Hãng bay', 'origin': 'Sân bay đi', 'dest': 'Sân bay đến'}[dimension],
                        choices, key=f'stream_filter_{source}_{pipeline}_{scope}_{dimension}')
                if picked:
                    selected = [r for r in selected if r[dimension] in picked]
        if not selected:
            st.info('Không có cửa sổ trong bộ lọc đã chọn.')
            return
        window_keys = sorted({(r['window_start_utc'], r['window_end_utc']) for r in selected}, reverse=True)
        window_title, follow_control = st.columns([1.7, 1], vertical_alignment='center')
        with follow_control:
            follow_latest = st.toggle('Tự theo cửa sổ mới nhất', value=True, key=f'stream_follow_{source}_{pipeline}_{scope}')
        if follow_latest:
            key = window_keys[0]
        else:
            key = st.selectbox('Cửa sổ chi tiết · UTC', window_keys,
                format_func=lambda item: f'{item[0]:%d/%m/%Y %H:%M} → {item[1]:%H:%M}', key=f'stream_window_{source}_{pipeline}_{scope}')
        end_label = key[1].strftime('%H:%M' if key[0].date() == key[1].date() else '%d/%m %H:%M')
        with window_title:
            st.markdown(f'<div class="window-heading"><h3>{key[0]:%d/%m/%Y · %H:%M} → {end_label} UTC</h3>'
                        f'<span class="scope-tag">{SCOPE_LABELS[scope]}</span></div>', unsafe_allow_html=True)
        latest = [r for r in selected if (r['window_start_utc'], r['window_end_utc']) == key]
        totals = summarize_windows(latest)
        with st.container(key='stream_kpis'):
            for col, label, field, style, help_text in zip(st.columns(5),
                    ['Chuyến quan sát', 'Trễ <15 phút', 'Trễ ≥15 phút', 'Hủy chuyến', 'Tỷ lệ đúng giờ'],
                    ['flights', 'on_time', 'delayed15', 'cancelled', 'otp_departure'],
                    ['number', 'number', 'number', 'number', 'percent'],
                    ['Flight_key phân biệt trong cửa sổ và cấp tổng hợp đã chọn; không phải mọi chuyến đang bay.',
                     'Số chuyến có departure delay hợp lệ dưới 15 phút.', 'Số chuyến có departure delay hợp lệ từ 15 phút.',
                     'Trạng thái hủy trong các chuyến quan sát.', 'On_time / dep_n. Chỉ dùng các chuyến có departure delay hợp lệ.']):
                col.metric(label, fmt(totals.get(field), style), help=help_text)
        st.markdown(f'<div class="stream-facts"><span>Mẫu delay hợp lệ <strong>{fmt(totals.get("dep_n"))}</strong></span>'
                    f'<span>Trễ ≥60′ <strong>{fmt(totals.get("delayed60"))}</strong></span>'
                    f'<span>Delay dương TB <strong>{fmt(totals.get("avg_dep_delay_pos"), "minutes")}</strong></span>'
                    '<span>Đếm trong từng cửa sổ quan sát</span></div>', unsafe_allow_html=True)
        if not all(r['delay_basis'] == 'departure' for r in latest):
            st.info('Bản ghi cũ chưa xác định departure-delay population. Tỷ lệ departure chỉ hiện khi có mẫu số phù hợp.')
        pulse, rankings, network, detail = st.tabs(['Nhịp vận hành', 'Hãng & sân bay', 'Mạng tuyến', 'Dữ liệu & chất lượng'])
        with pulse:
            left, right = st.columns([1.65, 1])
            timeline = stream_charts.timeline(selected)
            with left, st.container(border=True, key='aero_panel_stream_volume'):
                st.markdown('<div class="panel-kicker">TRAFFIC PULSE</div>', unsafe_allow_html=True)
                st.subheader('Nhịp chuyến bay theo cửa sổ')
                plot(stream_charts.volume(timeline), 350)
            with right, st.container(border=True, key='aero_panel_stream_donut'):
                st.markdown('<div class="panel-kicker">OBSERVED DEPARTURE DELAY</div>', unsafe_allow_html=True)
                st.subheader('Phân bố trễ khởi hành')
                plot(stream_charts.delay_donut(totals), 350)
                st.caption('Ba nhóm không chồng lấn trong dep_n. Trạng thái hủy/chuyển hướng được đếm riêng, không cộng vào donut này.')
            with st.container(border=True, key='aero_panel_stream_delay'):
                st.subheader('Diễn biến mức trễ')
                plot(stream_charts.punctuality(timeline), 320)
                st.caption('Trễ ≥60 phút là tập con của trễ ≥15 phút. Một chuyến có thể xuất hiện ở nhiều cửa sổ quan sát.')
        snapshot = pd.DataFrame([r for r in recent_records if (r['window_start_utc'], r['window_end_utc']) == key])
        with rankings:
            st.caption('Các bảng xếp hạng dùng đúng cửa sổ đang hiển thị; mỗi biểu đồ lấy một cấp tổng hợp riêng.')
            metric = st.selectbox('Chỉ số so sánh', ['flights', 'delayed15', 'cancelled', 'sum_dep_delay'],
                format_func=lambda m: {'flights': 'Số chuyến', 'delayed15': 'Trễ ≥15 phút', 'cancelled': 'Hủy chuyến',
                                      'sum_dep_delay': 'Tổng delay khởi hành dương (phút)'}[m], key='stream_rank_metric')
            columns = st.columns(3)
            for col, dimension, heading in zip(columns, DIMENSIONS, ['Hãng bay', 'Sân bay đi', 'Sân bay đến']):
                with col, st.container(border=True, key=f'aero_panel_stream_rank_{dimension}'):
                    st.subheader(heading)
                    data = snapshot[snapshot.scope == dimension]
                    plot(stream_charts.ranking(data, dimension, metric), 380)
        with network:
            routes = snapshot[snapshot.scope == 'origin_dest'].copy()
            st.caption('Tuyến bay ở cấp origin–dest trong cùng cửa sổ; không cộng các cấp hãng/sân bay vào số chuyến tuyến.')
            if routes.empty:
                st.info('Chưa có aggregate origin–dest cho cửa sổ này.')
            else:
                left, right = st.columns([1.2, 1])
                with left, st.container(border=True):
                    st.subheader('Luồng bay quan sát')
                    plot(charts.route_sankey(routes.nlargest(20, 'flights')), 430)
                with right, st.container(border=True):
                    st.subheader('Kết nối giữa các sân bay')
                    plot(stream_charts.route_heatmap(routes), 430)
        with detail:
            with st.expander('Cách đọc chỉ số', expanded=False):
                st.caption('KPI đếm flight_key trong một source, pipeline, cửa sổ và cấp tổng hợp. Không cộng các cấp grouping chồng lấn hoặc cộng nhiều cửa sổ thành số chuyến vật lý phân biệt.')
                st.caption('Đúng giờ = on_time / dep_n. Quan sát API là một mẫu theo filter/trang; thiếu delay giữ là thiếu. Thời gian API trả dữ liệu khác thời gian chuyến bay đổi trạng thái.')
            st.caption(f'Khoảng quan sát kết thúc tại {anchor:%d/%m/%Y %H:%M} UTC. Khoảng thiếu không được điền 0.')
            st.caption(f"Database: {db.name} · Đã đọc {report['read']:,} document · "
                       f"Bản ghi schema cũ đọc tương thích: {sum(r['legacy'] for r in records):,} · "
                       'Thời gian cửa sổ và thời gian ghi được giữ riêng.')
            visible = ['source', 'pipeline_id', 'scope', 'window_start_utc', 'window_end_utc', 'carrier', 'origin', 'dest',
                       'flights', 'dep_n', 'on_time', 'delayed15', 'delayed60', 'cancelled', 'diverted',
                       'sum_dep_delay', 'revision', 'ingested_at']
            data = pd.DataFrame(selected).sort_values(['window_start_utc', 'carrier', 'origin', 'dest'], ascending=[False, True, True, True])
            data = data[[field for field in visible if field in data]]
            st.dataframe(data, width='stretch', hide_index=True)
            st.download_button('↓ Tải cửa sổ đang lọc · CSV', data.to_csv(index=False).encode('utf-8-sig'),
                               file_name='aero_stream_windows.csv', mime='text/csv', key='stream_download')
            st.info('Đơn vị đếm: flight_key trong một source/window/group. Quan sát polling không phải toàn bộ chuyến bay; không diễn giải tổng nhiều cửa sổ là số chuyến vật lý phân biệt.')
    panel()
