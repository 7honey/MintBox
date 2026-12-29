import React from 'react';
import {
  ChevronRight,
  Flame,
  Film,
  History,
  Radio,
  Sparkles,
  Tv,
  Zap,
} from 'lucide-react';
import { DiscoverResponse, DoubanCardItem } from '../api';
import { ChibiMascot, CuteNavIcon } from '../components/CuteIcons';
import { MediaCard } from '../components/MediaCard';
import {
  AggregatedMediaGroup,
  MediaCategory,
  WatchHistoryItem,
} from '../../shared/types';

interface DiscoverViewProps {
  data: DiscoverResponse | null;
  loading: boolean;
  announcement: string;
  history: WatchHistoryItem[];
  onPlayDirect: (
    sourceId: string,
    vodId: string,
    routeIdx?: number,
    epIdx?: number,
    timeSec?: number,
    joinRoomId?: string
  ) => void;
  onQuickSearchAndPlay: (title: string, category?: MediaCategory) => void;
  onNavigateCatalog: (category: MediaCategory) => void;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  data,
  loading,
  announcement,
  history,
  onPlayDirect,
  onQuickSearchAndPlay,
  onNavigateCatalog,
}) => {
  return (
    <div className="space-y-8 pb-10">
      {/* Kawaii Chibi Welcome Banner */}
      <div className="px-4 py-3.5 rounded-3xl bg-gradient-to-r from-[#eafaf1] via-white to-[#f0fbf4] dark:from-[#12241b] dark:via-[#111c16] dark:to-[#12241b] border border-[#d1eee0] dark:border-[#213a2c] shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <ChibiMascot
            variant="welcome"
            floating
            className="w-14 h-14 md:w-16 md:h-16 shrink-0 drop-shadow-sm"
          />
          <div className="min-w-0 space-y-0.5">
            <div className="inline-flex items-center gap-1.5 text-xs md:text-sm font-bold text-brand-700 dark:text-brand-200">
              <Sparkles className="w-3.5 h-3.5 text-brand-500 shrink-0" />
              <span>欢迎来到 MintBox 薄荷剧场 · 一起快乐追剧追番吧 ✦</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {announcement || '内置 15+ 国内直连影视源，播放与下载前自动测速优选最快不卡线路～'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          {(['anime', 'movie', 'tv', 'short'] as MediaCategory[]).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => onNavigateCatalog(cat)}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#192b21] border border-[#dff2e7] dark:border-[#264233] text-brand-700 dark:text-brand-300 hover:bg-brand-100 hover:border-brand-200 transition-colors shadow-2xs"
            >
              {cat === 'anime'
                ? '🎀 动漫'
                : cat === 'movie'
                ? '🍿 电影'
                : cat === 'tv'
                ? '🌸 电视剧'
                : '✨ 短剧'}
            </button>
          ))}
        </div>
      </div>

      {/* Live Watch-Together Rooms Banner */}
      {data?.activeRooms && data.activeRooms.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-emerald-500 animate-pulse" />
            <h2 className="text-base font-bold">好友正在放映 · 一键同屏观看</h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.activeRooms.map((room: any) => (
              <button
                key={room.roomId}
                type="button"
                onClick={() =>
                  onPlayDirect(
                    room.sourceId,
                    room.vodId,
                    room.routeIndex,
                    room.episodeIndex,
                    room.currentTime,
                    room.roomId
                  )
                }
                className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 hover:border-emerald-400 text-left flex items-center justify-between gap-3 transition-all"
              >
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    房间 {room.roomId} · {room.memberCount} 人在线
                  </p>
                  <p className="text-sm font-bold truncate mt-0.5">
                    《{room.mediaTitle}》{room.episodeTitle}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    房主：{room.hostName}
                  </p>
                </div>
                <span className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold shrink-0">
                  加入一起看
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Continue Watching Strip */}
      {history.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold flex items-center gap-2">
              <CuteNavIcon name="library" className="w-5 h-5" />
              继续观看
            </h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 gap-3.5">
            {history.slice(0, 8).map((h) => {
              const mins = Math.floor(h.currentTime / 60);
              const secs = String(Math.floor(h.currentTime % 60)).padStart(2, '0');
              return (
                <MediaCard
                  key={`${h.sourceId}-${h.vodId}`}
                  title={h.title}
                  cover={h.cover}
                  category={h.category}
                  sourceBadge={h.sourceName}
                  progressText={`${h.episodeTitle} · ${mins}:${secs}`}
                  onClick={() =>
                    onPlayDirect(
                      h.sourceId,
                      h.vodId,
                      h.routeIndex,
                      h.episodeIndex,
                      h.currentTime
                    )
                  }
                />
              );
            })}
          </div>
        </section>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div
              key={idx}
              className="aspect-[2/3] rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse"
            />
          ))}
        </div>
      ) : (
        <>
          {/* 1. 人气番剧动漫 (首页首位) */}
          {data?.doubanAnime && data.doubanAnime.length > 0 && (
            <SectionBlock
              icon={<Flame className="w-4 h-4 text-pink-500" />}
              title="人气番剧动漫"
              subtitle="多源聚合 · 支持在线规则库、画质锐化与弹幕"
              onMore={() => onNavigateCatalog('anime')}
            >
              {data.doubanAnime.slice(0, 12).map((item: DoubanCardItem) => (
                <MediaCard
                  key={`db-anime-${item.id}`}
                  title={item.title}
                  cover={item.cover}
                  score={item.rate}
                  remarks={item.episodes_info || '热播番剧'}
                  category="anime"
                  onClick={() => onQuickSearchAndPlay(item.title, 'anime')}
                />
              ))}
            </SectionBlock>
          )}

          {/* 2. 热门院线与高分电影 */}
          {data?.doubanMovie && data.doubanMovie.length > 0 && (
            <SectionBlock
              icon={<Film className="w-4 h-4 text-brand-600" />}
              title="热门院线与高分电影"
              subtitle="自动测速优选流畅线路"
              onMore={() => onNavigateCatalog('movie')}
            >
              {data.doubanMovie.slice(0, 12).map((item: DoubanCardItem) => (
                <MediaCard
                  key={`db-mv-${item.id}`}
                  title={item.title}
                  cover={item.cover}
                  score={item.rate}
                  remarks={item.is_new ? '院线新片' : '口碑佳作'}
                  category="movie"
                  onClick={() => onQuickSearchAndPlay(item.title, 'movie')}
                />
              ))}
            </SectionBlock>
          )}

          {/* 3. 热播剧集风向标 (电视剧) */}
          {data?.doubanTv && data.doubanTv.length > 0 && (
            <SectionBlock
              icon={<Tv className="w-4 h-4 text-brand-500" />}
              title="热播剧集风向标"
              subtitle="点击自动全网多源检索播放"
              onMore={() => onNavigateCatalog('tv')}
            >
              {data.doubanTv.slice(0, 12).map((item: DoubanCardItem) => (
                <MediaCard
                  key={`db-tv-${item.id}`}
                  title={item.title}
                  cover={item.cover}
                  score={item.rate}
                  remarks={item.episodes_info || (item.is_new ? '近期新剧' : '')}
                  category="tv"
                  onClick={() => onQuickSearchAndPlay(item.title, 'tv')}
                />
              ))}
            </SectionBlock>
          )}

          {/* 4. 热门爽文短剧 */}
          {data?.shortDramas && data.shortDramas.length > 0 && (
            <SectionBlock
              icon={<Zap className="w-4 h-4 text-amber-500" />}
              title="热门爽文短剧 · 秒点秒播"
              onMore={() => onNavigateCatalog('short')}
            >
              {data.shortDramas.slice(0, 12).map((group: AggregatedMediaGroup) => (
                <MediaCard
                  key={group.groupKey}
                  title={group.title}
                  cover={group.cover}
                  remarks={group.remarks}
                  category="short"
                  subCategory={group.subCategory || '短剧'}
                  sourceCount={group.sources.length}
                  sourceBadge={group.primary.sourceName}
                  onClick={() =>
                    onPlayDirect(group.primary.sourceId, group.primary.vodId)
                  }
                />
              ))}
            </SectionBlock>
          )}
        </>
      )}
    </div>
  );
};

const SectionBlock: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  onMore?: () => void;
  children: React.ReactNode;
}> = ({ icon, title, subtitle, onMore, children }) => (
  <section className="space-y-3.5">
    <div className="flex items-center justify-between">
      <div className="flex items-baseline gap-2.5">
        <h2 className="text-base md:text-lg font-bold flex items-center gap-2">
          {icon}
          <span>{title}</span>
        </h2>
        {subtitle && (
          <span className="text-xs text-slate-400 hidden sm:inline">
            {subtitle}
          </span>
        )}
      </div>
      {onMore && (
        <button
          type="button"
          onClick={onMore}
          className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-500 hover:text-brand-500 transition-colors"
        >
          查看更多
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
      {children}
    </div>
  </section>
);
