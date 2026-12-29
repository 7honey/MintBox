import React, { useEffect, useState } from 'react';
import {
  ArrowDownWideNarrow,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Filter,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import { api } from '../api';
import { ChibiMascot, CuteNavIcon } from '../components/CuteIcons';
import { CATEGORY_LABELS, MediaCard } from '../components/MediaCard';
import {
  AREA_OPTIONS,
  CatalogSortBy,
  CATEGORY_GENRES,
  SORT_OPTIONS,
  YEAR_OPTIONS,
} from '../../shared/filterUtils';
import {
  AggregatedMediaGroup,
  MediaCategory,
  VideoSourceRule,
} from '../../shared/types';

interface CatalogViewProps {
  initialCategory: MediaCategory;
  sources: VideoSourceRule[];
  onCategoryChange: (cat: MediaCategory) => void;
  onSelectGroup: (group: AggregatedMediaGroup) => void;
}

const CATEGORIES: MediaCategory[] = [
  'all',
  'anime',
  'movie',
  'tv',
  'short',
  'variety',
];

export const CatalogView: React.FC<CatalogViewProps> = ({
  initialCategory,
  sources,
  onCategoryChange,
  onSelectGroup,
}) => {
  const [category, setCategory] = useState<MediaCategory>(initialCategory);
  const [genre, setGenre] = useState<string>('全部');
  const [area, setArea] = useState<string>('全部');
  const [year, setYear] = useState<string>('全部');
  const [sort, setSort] = useState<CatalogSortBy>('default');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [page, setPage] = useState<number>(1);

  const [expanded, setExpanded] = useState<boolean>(true);
  const [groups, setGroups] = useState<AggregatedMediaGroup[]>([]);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    setCategory(initialCategory);
    setGenre('全部');
    setPage(1);
  }, [initialCategory]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .catalog(category, page, sourceFilter, {
        genre,
        area,
        year,
        sort,
      })
      .then((res) => {
        if (!cancelled) setGroups(res.groups);
      })
      .catch(() => {
        if (!cancelled) setGroups([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [category, genre, area, year, sort, page, sourceFilter]);

  const enabledCmsSources = sources.filter(
    (s) => s.enabled && s.engine === 'cms_vod'
  );
  const genreOptions = CATEGORY_GENRES[category] || CATEGORY_GENRES.all;

  const activeFilterCount =
    (genre !== '全部' ? 1 : 0) +
    (area !== '全部' ? 1 : 0) +
    (year !== '全部' ? 1 : 0) +
    (sourceFilter !== 'all' ? 1 : 0) +
    (sort !== 'default' ? 1 : 0);

  const handleResetFilters = () => {
    setGenre('全部');
    setArea('全部');
    setYear('全部');
    setSort('default');
    setSourceFilter('all');
    setPage(1);
  };

  return (
    <div className="space-y-5 pb-10">
      {/* Multi-Dimensional Filter Panel (Soft Mint & Pure White) */}
      <section className="p-4 rounded-2xl bg-white dark:bg-[#111c16] border border-[#e0f2e8] dark:border-[#1f3328] shadow-sm space-y-3">
        {/* Row 1: Channel Categories + Collapse/Reset Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-slate-400 mr-1 shrink-0">
              频道
            </span>
            {CATEGORIES.map((cat) => {
              const active = cat === category;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCategory(cat);
                    setGenre('全部');
                    setPage(1);
                    onCategoryChange(cat);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs md:text-sm font-medium transition-all border ${
                    active
                      ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200 font-semibold'
                      : 'bg-[#f6fcf8] dark:bg-[#15241c] text-slate-600 dark:text-slate-300 border-transparent hover:bg-brand-50 hover:border-brand-100'
                  }`}
                >
                  {CATEGORY_LABELS[cat]}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium text-brand-700 dark:text-brand-300 bg-brand-50 hover:bg-brand-100 border border-brand-100 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                重置筛选 ({activeFilterCount})
              </button>
            )}

            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-medium text-slate-500 hover:text-brand-700 bg-[#f6fcf8] dark:bg-[#15241c] border border-[#e0f2e8] dark:border-[#1f3328]"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {expanded ? '收起筛选' : '展开题材/年份'}
              {expanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Expanded Rows: Genre / Area / Year */}
        {expanded && (
          <div className="space-y-2.5 pt-2.5 border-t border-[#ebf7f0] dark:border-[#1d3025]">
            {/* Row 2: Genre / Theme (题材) */}
            <FilterRow
              label="题材"
              options={genreOptions}
              value={genre}
              onChange={(v) => {
                setGenre(v);
                setPage(1);
              }}
            />

            {/* Row 3: Region / Area (地区) */}
            <FilterRow
              label="地区"
              options={AREA_OPTIONS}
              value={area}
              onChange={(v) => {
                setArea(v);
                setPage(1);
              }}
            />

            {/* Row 4: Release Year (年份) */}
            <FilterRow
              label="年份"
              options={YEAR_OPTIONS}
              value={year}
              onChange={(v) => {
                setYear(v);
                setPage(1);
              }}
            />
          </div>
        )}

        {/* Bottom Row: Sort + Source Selector + Result Summary */}
        <div className="pt-2.5 border-t border-[#ebf7f0] dark:border-[#1d3025] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 mr-1">
              <ArrowDownWideNarrow className="w-3.5 h-3.5" />
              排序
            </span>
            {SORT_OPTIONS.map((opt) => {
              const active = sort === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSort(opt.id);
                    setPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs transition-all border ${
                    active
                      ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200 font-semibold'
                      : 'border-transparent text-slate-500 dark:text-slate-400 hover:bg-brand-50 hover:text-brand-700'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2.5">
            {!loading && (
              <span className="text-[11px] text-slate-400">
                本页匹配 {groups.length} 部作品
              </span>
            )}
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#f6fcf8] dark:bg-[#15241c] border border-[#e0f2e8] dark:border-[#1f3328] text-xs">
              <Filter className="w-3.5 h-3.5 text-brand-500" />
              <select
                value={sourceFilter}
                onChange={(e) => {
                  setSourceFilter(e.target.value);
                  setPage(1);
                }}
                className="bg-transparent focus:outline-none font-medium text-slate-700 dark:text-slate-200"
              >
                <option value="all" className="dark:bg-slate-900">
                  全部 {enabledCmsSources.length} 个源智能聚合
                </option>
                {enabledCmsSources.map((s) => (
                  <option key={s.id} value={s.id} className="dark:bg-slate-900">
                    仅看：{s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Media Grid */}
      {loading ? (
        <div className="py-14 flex flex-col items-center justify-center text-slate-500">
          <ChibiMascot variant="search" floating className="w-24 h-24 mb-2" />
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 dark:text-brand-300">
            <RefreshCw className="w-3.5 h-3.5 animate-spin text-brand-500" />
            少女正在按题材与年份为你挑选片库...
          </span>
        </div>
      ) : groups.length === 0 ? (
        <div className="py-14 px-4 rounded-3xl bg-white dark:bg-[#111c16] border border-[#e0f2e8] dark:border-[#1f3328] text-center space-y-3 flex flex-col items-center">
          <ChibiMascot variant="search" className="w-24 h-24 opacity-95" />
          <p className="text-slate-500 text-sm">
            当前筛选组合（{CATEGORY_LABELS[category]}
            {genre !== '全部' ? ` · ${genre}` : ''}
            {area !== '全部' ? ` · ${area}` : ''}
            {year !== '全部' ? ` · ${year}` : ''}）下本页暂无结果哦～
          </p>
          <div className="flex items-center justify-center gap-2">
            {page > 1 && (
              <button
                type="button"
                onClick={() => setPage(1)}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-brand-100 text-brand-700 border border-brand-200"
              >
                回到第 1 页
              </button>
            )}
            {activeFilterCount > 0 && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-[#f6fcf8] border border-[#e0f2e8] text-slate-600"
              >
                清空筛选条件
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
          {groups.map((g) => {
            const metaLine = [g.year, g.area, g.remarks]
              .filter(Boolean)
              .slice(0, 2)
              .join(' · ');
            return (
              <MediaCard
                key={g.groupKey}
                title={g.title}
                cover={g.cover}
                remarks={metaLine || g.remarks}
                score={g.score}
                category={g.category}
                subCategory={g.subCategory}
                sourceCount={g.sources.length}
                sourceBadge={g.primary.sourceName}
                onClick={() => onSelectGroup(g)}
              />
            );
          })}
        </div>
      )}

      {/* Clean Pagination */}
      <div className="flex items-center justify-center gap-3 pt-4">
        <button
          type="button"
          disabled={page <= 1 || loading}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-[#111c16] border border-[#e0f2e8] dark:border-[#1f3328] hover:bg-brand-50 disabled:opacity-40"
        >
          <ChevronLeft className="w-4 h-4" />
          上一页
        </button>
        <span className="text-xs font-semibold px-3 py-1 rounded-lg bg-brand-50 text-brand-700 border border-brand-100">
          第 {page} 页
        </span>
        <button
          type="button"
          disabled={loading || groups.length === 0}
          onClick={() => setPage((p) => p + 1)}
          className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-[#111c16] border border-[#e0f2e8] dark:border-[#1f3328] hover:bg-brand-50 disabled:opacity-40"
        >
          下一页
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

const FilterRow: React.FC<{
  label: string;
  options: string[];
  value: string;
  onChange: (val: string) => void;
}> = ({ label, options, value, onChange }) => (
  <div className="flex items-start gap-2">
    <span className="text-xs font-semibold text-slate-400 pt-1 shrink-0 w-8">
      {label}
    </span>
    <div className="flex items-center gap-1.5 flex-wrap flex-1">
      {options.map((opt) => {
        const active = value === opt;
        return (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(opt)}
            className={`px-2.5 py-1 rounded-lg text-xs transition-all border ${
              active
                ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200 font-semibold'
                : 'border-transparent text-slate-600 dark:text-slate-300 hover:bg-brand-50 hover:text-brand-700'
            }`}
          >
            {opt}
          </button>
        );
      })}
    </div>
  </div>
);
