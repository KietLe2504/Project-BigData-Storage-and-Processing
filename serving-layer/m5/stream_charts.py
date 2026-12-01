"""Figures from one stream source/pipeline/scope. Missing windows stay missing."""
import pandas as pd
import plotly.graph_objects as go
from m5 import charts
from m5.stream_data import summarize_windows


def timeline(rows):
    groups = {}
    for row in rows:
        groups.setdefault((row['window_start_utc'], row['window_end_utc']), []).append(row)
    values = [{'period': key[0], 'window_end': key[1], **summarize_windows(items)} for key, items in sorted(groups.items())]
    df = pd.DataFrame(values).set_index('period')
    durations = {(end - start).total_seconds() for start, end in groups}
    if len(durations) == 1:
        step = next(iter(durations))
        if step > 0 and (df.index.max() - df.index.min()).total_seconds() / step <= 5000:
            df = df.reindex(pd.date_range(df.index.min(), df.index.max(), freq=pd.Timedelta(seconds=step)))
    df.index.name = 'period'
    return df.reset_index()


def volume(df):
    # Plotly area fill bridges NaN gaps even when the line has connectgaps=False.
    # Fill each observed run separately and show isolated windows as columns.
    color = charts.COLORS['traffic']
    fig = go.Figure(go.Scatter(x=df.period, y=df.flights, mode='lines+markers', connectgaps=False,
        line=dict(color=color, width=3), marker=dict(size=7), name='Chuyến / cửa sổ',
        hovertemplate='%{x|%d/%m %H:%M} UTC<br>%{y:,.0f} chuyến<extra></extra>'))
    observed = df.flights.notna()
    for _, run in df[observed].groupby((~observed).cumsum()):
        if len(run) > 1:
            fig.add_scatter(x=run.period, y=run.flights, mode='lines', fill='tozeroy',
                fillcolor=charts.rgba(color, .12), line=dict(color=color, width=0),
                showlegend=False, hoverinfo='skip')
        else:
            row = run.iloc[0]
            width = (row.window_end - row.period).total_seconds() * 750
            fig.add_bar(x=[row.period], y=[row.flights], width=[width],
                marker=dict(color=charts.rgba(color, .45), line=dict(color=color, width=1)),
                showlegend=False, hoverinfo='skip')
    fig.update_layout(xaxis_title='Bắt đầu cửa sổ · UTC', yaxis_title='Chuyến / cửa sổ',
                      yaxis_rangemode='tozero', barmode='overlay')
    return fig


def punctuality(df):
    fig = go.Figure()
    for key, label, color in [('on_time', 'Trễ <15 phút', 'ontime'), ('delayed15', 'Trễ ≥15 phút', 'delay'),
                              ('delayed60', 'Trễ ≥60 phút', 'cancel')]:
        if key in df and df[key].notna().any():
            fig.add_scatter(x=df.period, y=df[key], name=label, connectgaps=False, mode='lines+markers',
                            line=dict(color=charts.COLORS[color], width=2), marker=dict(size=6))
    fig.update_layout(xaxis_title='Bắt đầu cửa sổ · UTC', yaxis_title='Chuyến có delay hợp lệ', hovermode='x unified')
    return fig if fig.data else None


def delay_donut(totals):
    keys = ('on_time', 'delayed15', 'delayed60', 'dep_n')
    if any(totals.get(k) is None for k in keys) or not totals['dep_n']:
        return None
    values = [totals['on_time'], totals['delayed15'] - totals['delayed60'], totals['delayed60']]
    if any(v < 0 for v in values) or sum(values) != totals['dep_n']:
        return None
    fig = go.Figure(go.Pie(labels=['<15 phút', '15–59 phút', '≥60 phút'], values=values, hole=.72,
        marker=dict(colors=[charts.COLORS['ontime'], charts.COLORS['delay'], charts.COLORS['cancel']]),
        text=[f'{v / totals["dep_n"]:.0%}' if v else '' for v in values],
        textinfo='text', textposition='inside', textfont=dict(color='#0b1324'), hovertemplate='%{label}<br>%{value:,.0f} chuyến · %{percent}<extra></extra>'))
    fig.add_annotation(text=f"<b>{totals['dep_n']:,.0f}</b><br>mẫu hợp lệ", x=.5, y=.5, showarrow=False)
    fig.update_layout(legend=dict(orientation='h', y=-.1))
    return fig


def ranking(df, dimension, metric='flights'):
    if df.empty or metric not in df:
        return None
    data = df.dropna(subset=[metric]).nlargest(12, metric).sort_values(metric)
    if data.empty:
        return None
    fig = go.Figure(go.Bar(x=data[metric], y=data[dimension], orientation='h',
        marker=dict(color=data[metric], colorscale=[[0, '#164d64'], [1, '#5eead4']]),
        text=data[metric], texttemplate='%{text:,.0f}', textposition='outside',
        hovertemplate='%{y}<br>%{x:,.1f}<extra></extra>'))
    fig.update_layout(xaxis_title=charts.LABELS.get(metric, metric), yaxis_title=None)
    return fig


def route_heatmap(routes):
    if routes.empty:
        return None
    data = routes.nlargest(40, 'flights')
    grid = data.pivot(index='origin', columns='dest', values='flights')
    fig = go.Figure(go.Heatmap(z=grid.values, x=grid.columns, y=grid.index, xgap=4, ygap=4,
        colorscale=[[0, '#15344c'], [.5, '#258eaa'], [1, '#5eead4']], colorbar=dict(title='Chuyến'),
        hoverongaps=False, hovertemplate='%{y} → %{x}<br>%{z:,.0f} chuyến / cửa sổ<extra></extra>'))
    fig.update_layout(xaxis_title='Sân bay đến', yaxis_title='Sân bay đi')
    return fig
