import React, { useEffect, useState } from 'react';
import { CalendarDays, Clock, RefreshCw } from 'lucide-react';
import { AnimeCalendarDay, api, proxyImageUrl } from '../api';
import { ChibiMascot, CuteNavIcon } from '../components/CuteIcons';
import { MediaCategory } from '../../shared/types';

interface CalendarViewProps {
  onQuickSearchAndPlay: (title: string, category?: MediaCategory) => void;
}

const WEEK_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export const CalendarView: React.FC<CalendarViewProps> = ({
  onQuickSearchAndPlay,
}) => {
  const [days, setDays] = useState<AnimeCalendarDay[]>([]);
  const [selectedDay, setSelectedDay] = useState<number>(
    ((new Date().getDay() + 6) % 7) + 1
  );
  const [regionFilter, setRegionFilter] = useState<'all' | '番剧' | '国创'>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    api
      .calendar()
      .then((res) => {
        setDays(res.days);
        const today = res.days.find((d) => d.isToday);
        if (today) setSelectedDay(today.dayOfWeek);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const currentDayObj = days.find((d) => d.dayOfWeek === selectedDay);
  const episodes = (currentDayObj?.episodes || []).filter((ep) =>
    regionFilter === 'all' ? true : ep.region === regionFilter
  );
  const totalSeasonCount = days.reduce((s, d) => s + (d.episodes?.length || 0), 0);

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ChibiMascot variant="welcome" className="w-12 h-12 shrink-0 hidden sm:block" />
          <div>
            <h1 className="text-lg font-bold flex items-center gap-2">
              <CuteNavIcon name="calendar" className="w-6 h-6" />
              每日追番放送表
              {totalSeasonCount > 0 && (
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-brand-100 text-brand-700 dark:bg-brand-900/40 dark:text-brand-200">
                  当季共 {totalSeasonCount} 部
                </span>
              )}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              融合全网新番目录与国内放送时间表，覆盖全部当季日本新番与国创动漫，点击即多源测速播放
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-white dark:bg-[#111c16] p-1 rounded-xl border border-[#dcefe4] dark:border-[#1f3328]">
          {(['all', '番剧', '国创'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRegionFilter(r)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors border ${
                regionFilter === r
                  ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200 font-semibold'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-brand-50'
              }`}
            >
              {r === 'all' ? '全部新番' : r === '番剧' ? '日本番剧' : '国创动漫'}
            </button>
          ))}
        </div>
      </div>

      {/* Mon-Sun Day Tabs */}
      <div className="grid grid-cols-7 gap-2">
        {WEEK_NAMES.map((label, idx) => {
          const dow = idx + 1;
          const dayInfo = days.find((d) => d.dayOfWeek === dow);
          const dayCount = (dayInfo?.episodes || []).filter((ep) =>
            regionFilter === 'all' ? true : ep.region === regionFilter
          ).length;
          const active = dow === selectedDay;
          return (
            <button
              key={dow}
              type="button"
              onClick={() => setSelectedDay(dow)}
              className={`py-2.5 px-2 rounded-xl text-center border transition-all ${
                active
                  ? 'bg-brand-100 border-brand-200 text-brand-700 dark:bg-brand-900/40 dark:border-brand-700 dark:text-brand-200 font-semibold'
                  : 'bg-white dark:bg-[#111c16] border-[#e0f2e8] dark:border-[#1f3328] text-slate-700 dark:text-slate-200 hover:bg-brand-50 hover:border-brand-200'
              }`}
            >
              <div className="text-xs md:text-sm font-bold flex items-center justify-center gap-1">
                <span>{label}</span>
                {dayInfo?.isToday && (
                  <span
                    className={`text-[10px] px-1 rounded ${
                      active
                        ? 'bg-white text-brand-700 dark:bg-brand-800 dark:text-brand-100'
                        : 'bg-brand-50 text-brand-600 dark:text-brand-400'
                    }`}
                  >
                    今
                  </span>
                )}
              </div>
              <div
                className={`text-[10px] mt-0.5 ${
                  active ? 'text-brand-600/80 dark:text-brand-300/80' : 'text-slate-400'
                }`}
              >
                {dayInfo?.date ? `${dayInfo.date} · ` : ''}
                {dayCount}部
              </div>
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="py-16 flex flex-col items-center justify-center text-slate-500">
          <ChibiMascot variant="search" floating className="w-20 h-20 mb-2" />
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 dark:text-brand-300">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-brand-500" />
            正在同步当季全部新番放送表...
          </span>
        </div>
      ) : episodes.length === 0 ? (
        <div className="py-16 text-center text-slate-400 text-sm">
          当日暂无排播记录
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {episodes.map((ep) => (
            <button
              key={ep.id}
              type="button"
              onClick={() => onQuickSearchAndPlay(ep.title, 'anime')}
              className="group p-3 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] hover:border-brand-400/70 hover:shadow-md text-left flex items-center gap-3.5 transition-all"
            >
              {ep.cover ? (
                <img
                  src={proxyImageUrl(ep.cover)}
                  alt={ep.title}
                  loading="lazy"
                  className="w-16 h-20 rounded-xl object-cover bg-[#edf9f2] dark:bg-slate-800 shrink-0"
                />
              ) : (
                <div className="w-16 h-20 rounded-xl bg-[#edf9f2] dark:bg-slate-800 flex items-center justify-center text-brand-500 font-bold text-lg shrink-0">
                  番
                </div>
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      ep.region === '国创'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : 'bg-pink-500/15 text-pink-600 dark:text-pink-400'
                    }`}
                  >
                    {ep.region}
                  </span>
                  {ep.score && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-brand-50 dark:bg-brand-900/40 text-brand-700 dark:text-brand-300">
                      ★ {ep.score}
                    </span>
                  )}
                  {ep.pubTime && (
                    <span className="inline-flex items-center gap-0.5 text-[11px] text-slate-400">
                      <Clock className="w-3 h-3" />
                      {ep.pubTime}
                    </span>
                  )}
                </div>
                <h3 className="text-sm font-semibold truncate group-hover:text-brand-600 transition-colors">
                  {ep.title}
                </h3>
                <p className="text-xs text-brand-600 dark:text-brand-400 truncate">
                  {ep.pubIndex || '当季热播更新'}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
