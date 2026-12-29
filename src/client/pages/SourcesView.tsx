import React, { useState } from 'react';
import {
  Activity,
  CheckCircle2,
  CloudDownload,
  Download,
  Globe,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  api,
  getApiBaseUrl,
  isNativeIosApp,
  isStandaloneAndroid,
  setApiBaseUrl,
  setStoredAccessCode,
} from '../api';
import {
  MediaCategory,
  PlatformSettings,
  RepoRuleEntry,
  VideoSourceRule,
} from '../../shared/types';
import { ChibiMascot, CuteNavIcon } from '../components/CuteIcons';
import { CATEGORY_LABELS } from '../components/MediaCard';

interface SourcesViewProps {
  sources: VideoSourceRule[];
  settings: Omit<PlatformSettings, 'accessCode'> & {
    requireAccessCode: boolean;
  };
  onSourcesChanged: (sources: VideoSourceRule[]) => void;
  onSettingsChanged: (settings: any) => void;
  onReloadBootstrap: () => void;
}

export const SourcesView: React.FC<SourcesViewProps> = ({
  sources,
  settings,
  onSourcesChanged,
  onSettingsChanged,
  onReloadBootstrap,
}) => {
  const [testingAll, setTestingAll] = useState(false);
  const [testingSingleId, setTestingSingleId] = useState<string | null>(null);

  // Online Rule Repository Store Modal
  const [showRepoModal, setShowRepoModal] = useState(false);
  const [repoUrlInput, setRepoUrlInput] = useState(
    () => localStorage.getItem('mintbox_custom_rule_repo') || ''
  );
  const [repoLoading, setRepoLoading] = useState(false);
  const [repoItems, setRepoItems] = useState<RepoRuleEntry[]>([]);
  const [repoSearch, setRepoSearch] = useState('');
  const [repoInstallingName, setRepoInstallingName] = useState<string | null>(
    null
  );
  const [repoMsg, setRepoMsg] = useState('');

  // Universal Import Modal
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importMsg, setImportMsg] = useState('');

  // Visual Create Source / Kazumi Rule Modal
  const [showCreate, setShowCreate] = useState(false);
  const [createEngine, setCreateEngine] = useState<'cms_vod' | 'kazumi_rule'>('cms_vod');
  const [newName, setNewName] = useState('');
  const [newApiUrl, setNewApiUrl] = useState('');
  const [kzBaseUrl, setKzBaseUrl] = useState('');
  const [kzSearchUrl, setKzSearchUrl] = useState('');
  const [kzSearchList, setKzSearchList] = useState('');
  const [kzSearchName, setKzSearchName] = useState('');
  const [kzSearchResult, setKzSearchResult] = useState('');
  const [kzChapterRoads, setKzChapterRoads] = useState('');
  const [kzChapterResult, setKzChapterResult] = useState('');

  // Platform & Connection Settings
  const [siteName, setSiteName] = useState(settings.siteName);
  const [announcement, setAnnouncement] = useState(settings.announcement);
  const [accessCodeInput, setAccessCodeInput] = useState('');
  const [safeFilter, setSafeFilter] = useState(settings.safeFilter);
  const [defaultProxyStream, setDefaultProxyStream] = useState(
    settings.defaultProxyStream
  );
  const [remoteServerInput, setRemoteServerInput] = useState(getApiBaseUrl());
  const [settingsSavedMsg, setSettingsSavedMsg] = useState('');

  const loadRuleRepo = async (overrideUrl?: string) => {
    const targetUrl =
      overrideUrl !== undefined ? overrideUrl.trim() : repoUrlInput.trim();
    setRepoLoading(true);
    setRepoMsg('');
    try {
      const res = await api.getRuleRepoIndex(targetUrl || undefined);
      setRepoItems(res.items || []);
    } catch (err: any) {
      setRepoMsg(err?.message || '拉取在线规则仓库失败，请稍后重试');
      setRepoItems([]);
    } finally {
      setRepoLoading(false);
    }
  };

  const handleOpenRepoStore = () => {
    setShowRepoModal(true);
    loadRuleRepo();
  };

  const handleInstallRepoRule = async (names: string[]) => {
    if (names.length === 0) return;
    setRepoInstallingName(names.length === 1 ? names[0] : '__bulk__');
    setRepoMsg('');
    try {
      const targetUrl = repoUrlInput.trim() || undefined;
      const res = await api.installRepoRules(names, targetUrl);
      onSourcesChanged(res.sources);
      setRepoMsg(
        `成功安装/更新 ${res.installedCount} 条规则${
          res.failedNames.length > 0
            ? `（${res.failedNames.length} 条获取失败）`
            : ' ✓'
        }`
      );
      await loadRuleRepo(targetUrl || '');
    } catch (err: any) {
      setRepoMsg(err?.message || '安装规则失败');
    } finally {
      setRepoInstallingName(null);
    }
  };

  const handleUpdateAllRepoRules = async () => {
    setRepoInstallingName('__update_all__');
    setRepoMsg('');
    try {
      const targetUrl = repoUrlInput.trim() || undefined;
      const res = await api.updateAllRepoRules(targetUrl);
      onSourcesChanged(res.sources);
      setRepoMsg(
        res.updatedCount > 0
          ? `已将 ${res.updatedCount} 条社区规则更新至最新版本 ✓`
          : `已检查 ${res.totalChecked} 条在线规则，当前已装规则均为最新版 ✓`
      );
      await loadRuleRepo(targetUrl || '');
    } catch (err: any) {
      setRepoMsg(err?.message || '检查规则更新失败');
    } finally {
      setRepoInstallingName(null);
    }
  };

  const handleTestAll = async () => {
    setTestingAll(true);
    try {
      const res = await api.testAllSources();
      onSourcesChanged(res.sources);
    } finally {
      setTestingAll(false);
    }
  };

  const handleTestSingle = async (id: string) => {
    setTestingSingleId(id);
    try {
      await api.testSource(id);
      const updated = await api.getSources();
      onSourcesChanged(updated.sources);
    } finally {
      setTestingSingleId(null);
    }
  };

  const handleToggleEnable = async (src: VideoSourceRule) => {
    const res = await api.updateSource(src.id, { enabled: !src.enabled });
    onSourcesChanged(res.sources);
  };

  const handleDelete = async (id: string) => {
    const res = await api.deleteSource(id);
    onSourcesChanged(res.sources);
  };

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImportMsg('');
    try {
      const res = await api.importSources(importText);
      onSourcesChanged(res.sources);
      setImportMsg(`成功导入 ${res.importedCount} 个资源源 / 网页解析规则！`);
      setImportText('');
      setTimeout(() => {
        setShowImport(false);
        setImportMsg('');
      }, 1200);
    } catch (err: any) {
      setImportMsg(err?.message || '导入失败');
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    if (createEngine === 'cms_vod') {
      const res = await api.createSource({
        name: newName.trim(),
        engine: 'cms_vod',
        enabled: true,
        priority: 82,
        apiUrl: newApiUrl.trim(),
        tags: ['tv', 'short', 'anime', 'movie', 'variety'],
        note: '手动添加 CMS 视频源',
      });
      onSourcesChanged(res.sources);
    } else {
      const res = await api.createSource({
        name: newName.trim(),
        engine: 'kazumi_rule',
        enabled: true,
        priority: 75,
        tags: ['anime'],
        note: `自定义网页解析规则 · ${kzBaseUrl}`,
        kazumi: {
          api: '4',
          type: 'anime',
          name: newName.trim(),
          baseURL: kzBaseUrl.trim(),
          searchURL: kzSearchUrl.trim(),
          searchList: kzSearchList.trim(),
          searchName: kzSearchName.trim(),
          searchResult: kzSearchResult.trim(),
          chapterRoads: kzChapterRoads.trim() || undefined,
          chapterResult: kzChapterResult.trim(),
        },
      });
      onSourcesChanged(res.sources);
    }

    setShowCreate(false);
    setNewName('');
    setNewApiUrl('');
  };

  const handleExportRules = () => {
    const blob = new Blob([JSON.stringify(sources, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mintbox-sources-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const patch: any = {
      siteName,
      announcement,
      safeFilter,
      defaultProxyStream,
    };
    if (accessCodeInput !== '') {
      patch.accessCode =
        accessCodeInput === 'CLEAR' ? '' : accessCodeInput.trim();
      if (patch.accessCode) setStoredAccessCode(patch.accessCode);
      else setStoredAccessCode('');
    }
    const res = await api.updateSettings(patch);
    onSettingsChanged(res.settings);
    setAccessCodeInput('');
    setSettingsSavedMsg('平台设置已保存 ✓');
    setTimeout(() => setSettingsSavedMsg(''), 2000);
  };

  const handleApplyRemoteServer = () => {
    setApiBaseUrl(remoteServerInput);
    onReloadBootstrap();
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Header & Bulk Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ChibiMascot variant="search" className="w-12 h-12 shrink-0 hidden sm:block" />
          <div>
            <h1 className="text-lg font-bold flex items-center gap-2">
              <CuteNavIcon name="sources" className="w-6 h-6" />
              多源矩阵与自定义规则中心
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              解耦播放器与数据源：同时兼容标准影视接口与 XPath/JSON 网页解析规则
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleOpenRepoStore}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-brand-100 hover:bg-brand-200/80 text-brand-700 border border-brand-200 transition-colors"
          >
            <Store className="w-3.5 h-3.5" />
            在线规则仓库
          </button>

          <button
            type="button"
            disabled={testingAll}
            onClick={handleTestAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
          >
            <Activity className={`w-3.5 h-3.5 ${testingAll ? 'animate-spin' : ''}`} />
            {testingAll ? '正在并发测速...' : '一键全部测速'}
          </button>

          <button
            type="button"
            onClick={() => setShowImport(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-brand-500 hover:bg-brand-600 text-white"
          >
            <Upload className="w-3.5 h-3.5" />
            万能规则导入
          </button>

          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328]"
          >
            <Plus className="w-3.5 h-3.5" />
            新建源 / 规则
          </button>

          <button
            type="button"
            onClick={handleExportRules}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328]"
          >
            <Download className="w-3.5 h-3.5" />
            导出分享
          </button>

          <button
            type="button"
            onClick={() => {
              if (window.confirm('确认恢复内置默认国内直连源列表？')) {
                api.resetSources().then((r) => onSourcesChanged(r.sources));
              }
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs text-slate-500 hover:text-rose-500"
            title="恢复默认内置源"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Sources Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {sources.map((src) => {
          const latency = src.latencyMs;
          let latencyBadge = (
            <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-400">
              未测速
            </span>
          );
          if (typeof latency === 'number') {
            if (latency < 0) {
              latencyBadge = (
                <span className="text-[11px] px-2 py-0.5 rounded bg-rose-500/15 text-rose-500 font-medium">
                  超时不可达
                </span>
              );
            } else if (latency < 800) {
              latencyBadge = (
                <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 font-semibold">
                  {latency} ms 极速
                </span>
              );
            } else {
              latencyBadge = (
                <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 font-semibold">
                  {latency} ms
                </span>
              );
            }
          }

          return (
            <div
              key={src.id}
              className={`p-4 rounded-2xl border transition-all ${
                src.enabled
                  ? 'bg-white dark:bg-[#111c16] border-[#dcefe4] dark:border-[#1f3328]'
                  : 'bg-slate-100/60 dark:bg-slate-900/40 border-slate-200/40 dark:border-slate-800/40 opacity-70'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-bold truncate">{src.name}</h3>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-semibold ${
                        src.engine === 'kazumi_rule'
                          ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400'
                          : 'bg-brand-500/15 text-brand-600 dark:text-brand-400'
                      }`}
                    >
                      {src.engine === 'kazumi_rule' ? '网页解析规则' : 'CMS 影视源'}
                    </span>
                    {latencyBadge}
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {src.note || src.apiUrl || src.kazumi?.baseURL}
                  </p>

                  <div className="flex items-center gap-1 pt-1 flex-wrap">
                    {(src.tags || []).map((t: MediaCategory) => (
                      <span
                        key={t}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                      >
                        {CATEGORY_LABELS[t]}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={testingSingleId === src.id}
                    onClick={() => handleTestSingle(src.id)}
                    className="px-2.5 py-1 rounded-lg text-xs bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700"
                  >
                    {testingSingleId === src.id ? '...' : '测速'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleToggleEnable(src)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                      src.enabled
                        ? 'bg-brand-100 text-brand-700 border-brand-200 dark:bg-brand-900/40 dark:text-brand-200'
                        : 'bg-slate-100 dark:bg-slate-800 border-transparent text-slate-500'
                    }`}
                  >
                    {src.enabled ? '已启用' : '已停用'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDelete(src.id)}
                    className="p-1 text-slate-400 hover:text-rose-500"
                    title="删除该源"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Platform Settings & Desktop Remote Server Connection */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          onSubmit={handleSaveSettings}
          className="p-5 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] space-y-4"
        >
          <h2 className="text-base font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-brand-500" />
            平台安全与好友共享设置
          </h2>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-slate-500 mb-1">平台名称</label>
              <input
                type="text"
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">首页好友公告栏</label>
              <input
                type="text"
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-slate-500 mb-1">
                好友访问口令（当前状态：
                {settings.requireAccessCode ? '已开启口令保护' : '免口令直接访问'}
                ，输入 CLEAR 可取消口令）
              </label>
              <input
                type="text"
                value={accessCodeInput}
                onChange={(e) => setAccessCodeInput(e.target.value)}
                placeholder="留空不修改；部署在公网时建议设置朋友专属口令"
                className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
              />
            </div>

            <label className="flex items-center justify-between py-1 cursor-pointer">
              <span>开启纯净内容过滤（自动屏蔽低俗/违规分类）</span>
              <input
                type="checkbox"
                checked={safeFilter}
                onChange={(e) => setSafeFilter(e.target.checked)}
                className="accent-brand-600 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between py-1 cursor-pointer">
              <span>默认开启服务端流媒体代理加速（解决跨域或特殊源防盗链）</span>
              <input
                type="checkbox"
                checked={defaultProxyStream}
                onChange={(e) => setDefaultProxyStream(e.target.checked)}
                className="accent-brand-600 w-4 h-4"
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-1">
            <span className="text-xs text-emerald-500">{settingsSavedMsg}</span>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white text-xs font-semibold"
            >
              保存设置
            </button>
          </div>
        </form>

        {/* Remote Friend Server Sync (especially useful inside packaged Desktop App!) */}
        <div className="p-5 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] space-y-4">
          <h2 className="text-base font-bold flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Server className="w-5 h-5 text-brand-600" />
              多端联机与共享服务器连接
            </span>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 font-medium">
              {isNativeIosApp()
                ? '🍎 iOS 原生独立直连模式'
                : isStandaloneAndroid()
                ? '📱 安卓本机独立直连模式'
                : getApiBaseUrl()
                ? '🌐 已连接远程好友服务器'
                : '🖥️ 本机服务引擎运行中'}
            </span>
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            默认情况下，桌面客户端使用内置本地引擎独立运行；如果你或朋友在服务器上运行了
            <code className="mx-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
              kazetv-server
            </code>
            ，在此填入服务器地址即可共享同一个追剧库、安利墙与「好友一起看」放映室！
          </p>

          <div className="space-y-2 text-xs">
            <label className="block text-slate-500">
              远程服务器地址（留空则使用当前本机服务）
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={remoteServerInput}
                onChange={(e) => setRemoteServerInput(e.target.value)}
                placeholder="例如: http://192.168.1.100:3090"
                className="flex-1 px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleApplyRemoteServer}
                className="px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-semibold"
              >
                切换连接
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 text-xs text-slate-500 space-y-1.5">
            <div className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-brand-500" />
              如何分享给手机 / 平板上的朋友？
            </div>
            <p>
              1. 电脑或服务器运行 MintBox 后，让朋友用浏览器打开终端提示的局域网/公网地址；
            </p>
            <p>
              2. iOS Safari 点击「分享 → 添加到主屏幕」，Android / PC Chrome 点击地址栏「安装 MintBox」即可获得原生全屏 App 体验。
            </p>
          </div>
        </div>
      </div>

      {/* Online Community Rule Repository Store Modal */}
      {showRepoModal && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-3xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ChibiMascot variant="welcome" className="w-10 h-10 shrink-0" />
                <div>
                  <h3 className="text-base font-bold flex items-center gap-1.5">
                    <Store className="w-4 h-4 text-brand-600" />
                    在线社区规则仓库
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    国内 CDN 加速拉取最新动漫与全品类解析规则，支持一键安装与自动检测版本更新
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRepoModal(false)}
                className="px-3 py-1.5 rounded-xl text-xs bg-[#f6fcf8] dark:bg-slate-800 border border-[#e0f2e8] dark:border-slate-700"
              >
                关闭
              </button>
            </div>

            {/* Custom Repo Mirror URL + Actions */}
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={repoUrlInput}
                onChange={(e) => setRepoUrlInput(e.target.value)}
                placeholder="留空使用默认国内加速规则仓库，或填入自定义 index.json 仓库地址..."
                className="flex-1 min-w-[200px] px-3 py-2 rounded-xl text-xs bg-[#f6fcf8] dark:bg-slate-800 border border-[#e0f2e8] dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-200"
              />
              <button
                type="button"
                disabled={repoLoading}
                onClick={() => {
                  localStorage.setItem(
                    'mintbox_custom_rule_repo',
                    repoUrlInput.trim()
                  );
                  loadRuleRepo(repoUrlInput.trim());
                }}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-brand-100 hover:bg-brand-200/80 text-brand-700 border border-brand-200"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${repoLoading ? 'animate-spin' : ''}`}
                />
                刷新仓库
              </button>
              <button
                type="button"
                disabled={repoLoading || repoInstallingName !== null}
                onClick={handleUpdateAllRepoRules}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
              >
                <CloudDownload className="w-3.5 h-3.5" />
                一键更新已装
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={repoSearch}
                onChange={(e) => setRepoSearch(e.target.value)}
                placeholder="筛选规则名称..."
                className="w-52 px-3 py-1.5 rounded-xl text-xs bg-[#f6fcf8] dark:bg-slate-800 border border-[#e0f2e8] dark:border-slate-700 focus:outline-none"
              />
              {repoItems.length > 0 && (
                <button
                  type="button"
                  disabled={repoInstallingName !== null}
                  onClick={() =>
                    handleInstallRepoRule(
                      repoItems
                        .filter((it) => !it.installed || it.hasUpdate)
                        .map((it) => it.name)
                    )
                  }
                  className="text-xs font-semibold text-brand-700 dark:text-brand-300 hover:underline disabled:opacity-50"
                >
                  一键安装全部未装 / 待更新规则 (
                  {repoItems.filter((it) => !it.installed || it.hasUpdate).length})
                </button>
              )}
            </div>

            {repoMsg && (
              <div className="px-3.5 py-2 rounded-xl bg-brand-50 dark:bg-brand-900/30 border border-brand-200 text-xs text-brand-700 dark:text-brand-200 font-medium">
                {repoMsg}
              </div>
            )}

            <div className="flex-1 overflow-y-auto pr-1 space-y-2">
              {repoLoading ? (
                <div className="py-12 flex flex-col items-center justify-center text-slate-400">
                  <ChibiMascot variant="search" floating className="w-16 h-16 mb-2" />
                  <span className="text-xs">正在从国内加速镜像拉取规则索引...</span>
                </div>
              ) : repoItems.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  暂未获取到规则列表，可尝试点击刷新或填写自定义镜像仓库地址
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {repoItems
                    .filter((it) =>
                      repoSearch.trim()
                        ? it.name
                            .toLowerCase()
                            .includes(repoSearch.trim().toLowerCase())
                        : true
                    )
                    .map((item) => {
                      const busy =
                        repoInstallingName === item.name ||
                        repoInstallingName === '__bulk__' ||
                        repoInstallingName === '__update_all__';
                      return (
                        <div
                          key={item.name}
                          className="p-3 rounded-2xl bg-[#f8fdf9] dark:bg-[#15241c] border border-[#e0f2e8] dark:border-[#21382c] flex items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs font-bold truncate">
                                {item.name}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-brand-100/80 dark:bg-brand-900/50 text-brand-700 dark:text-brand-200 font-semibold">
                                v{item.version}
                              </span>
                              {item.antiCrawlerEnabled && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100/80 text-amber-700">
                                  需验证
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {item.lastUpdate
                                ? `更新于 ${new Date(item.lastUpdate).toLocaleDateString(
                                    'zh-CN'
                                  )}`
                                : '社区维护动漫源'}
                              {item.installed && item.installedVersion
                                ? ` · 本地 v${item.installedVersion}`
                                : ''}
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleInstallRepoRule([item.name])}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 border transition-colors ${
                              item.hasUpdate
                                ? 'bg-amber-100 text-amber-800 border-amber-200 hover:bg-amber-200'
                                : item.installed
                                ? 'bg-white dark:bg-slate-800 text-brand-600 border-brand-200/80 hover:bg-brand-50'
                                : 'bg-brand-100 text-brand-700 border-brand-200 hover:bg-brand-200/80'
                            }`}
                          >
                            {busy ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : item.installed && !item.hasUpdate ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : (
                              <CloudDownload className="w-3 h-3" />
                            )}
                            {item.hasUpdate
                              ? '更新'
                              : item.installed
                              ? '重装'
                              : '安装'}
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Universal Rule Importer Modal */}
      {showImport && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleImportSubmit}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] p-5 space-y-4 shadow-2xl"
          >
            <h3 className="text-base font-bold">万能资源源 & 解析规则导入</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              支持自动识别以下任意格式：
              <br />• <b>社区解析规则</b>：粘贴标准 XPath / API JSON 规则、规则分享编码，或直接粘贴单条远程 <code>.json</code> 规则链接
              <br />• <b>聚合源配置</b>：粘贴标准 <code>config.json</code> 接口配置
              <br />• <b>极简链接列表</b>：每行一条{' '}
              <code>源名称,https://域名/api.php/provide/vod</code>
            </p>

            <textarea
              rows={7}
              required
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder='在此粘贴 JSON 规则配置或 api.php/provide/vod 接口地址...'
              className="w-full rounded-xl p-3 text-xs font-mono bg-slate-100 dark:bg-slate-800/90 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />

            {importMsg && (
              <p className="text-xs text-brand-500 font-medium">{importMsg}</p>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowImport(false)}
                className="px-4 py-2 rounded-lg text-xs bg-slate-100 dark:bg-slate-800"
              >
                关闭
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-brand-600 text-white"
              >
                解析并导入
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Visual Create Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSubmit}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <h3 className="text-base font-bold">新建数据源 / XPath 网页解析规则</h3>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setCreateEngine('cms_vod')}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold border ${
                  createEngine === 'cms_vod'
                    ? 'bg-brand-100 text-brand-700 border-brand-200'
                    : 'bg-slate-100 dark:bg-slate-800 border-transparent'
                }`}
              >
                标准 CMS 影视资源站 API
              </button>
              <button
                type="button"
                onClick={() => setCreateEngine('kazumi_rule')}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold border ${
                  createEngine === 'kazumi_rule'
                    ? 'bg-brand-100 text-brand-700 border-brand-200'
                    : 'bg-slate-100 dark:bg-slate-800 border-transparent'
                }`}
              >
                XPath 网页解析规则
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-500 mb-1">源 / 规则名称</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="例如：极速短剧源 或 某动漫站"
                  className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
                />
              </div>

              {createEngine === 'cms_vod' ? (
                <div>
                  <label className="block text-slate-500 mb-1">
                    API 接口地址 (api.php/provide/vod)
                  </label>
                  <input
                    type="url"
                    required
                    value={newApiUrl}
                    onChange={(e) => setNewApiUrl(e.target.value)}
                    placeholder="https://example.com/api.php/provide/vod/"
                    className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
                  />
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-slate-500 mb-1">站点主页 baseURL</label>
                    <input
                      type="url"
                      required
                      value={kzBaseUrl}
                      onChange={(e) => setKzBaseUrl(e.target.value)}
                      placeholder="https://www.example.com"
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">
                      搜索地址 searchURL (用 @keyword 代表搜索词)
                    </label>
                    <input
                      type="text"
                      required
                      value={kzSearchUrl}
                      onChange={(e) => setKzSearchUrl(e.target.value)}
                      placeholder="https://www.example.com/search?wd=@keyword"
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-500 mb-1">列表容器 searchList (XPath)</label>
                      <input
                        type="text"
                        required
                        value={kzSearchList}
                        onChange={(e) => setKzSearchList(e.target.value)}
                        placeholder="//div[@class='item']"
                        className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 mb-1">标题节点 searchName (XPath)</label>
                      <input
                        type="text"
                        required
                        value={kzSearchName}
                        onChange={(e) => setKzSearchName(e.target.value)}
                        placeholder=".//a/@title"
                        className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-500 mb-1">详情链接 searchResult (XPath)</label>
                      <input
                        type="text"
                        required
                        value={kzSearchResult}
                        onChange={(e) => setKzSearchResult(e.target.value)}
                        placeholder=".//a"
                        className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-500 mb-1">线路列表 chapterRoads (可选)</label>
                      <input
                        type="text"
                        value={kzChapterRoads}
                        onChange={(e) => setKzChapterRoads(e.target.value)}
                        placeholder="//ul[@class='playlist']"
                        className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">剧集链接 chapterResult (XPath)</label>
                    <input
                      type="text"
                      required
                      value={kzChapterResult}
                      onChange={(e) => setKzChapterResult(e.target.value)}
                      placeholder=".//li/a"
                      className="w-full px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 focus:outline-none"
                    />
                  </div>
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 rounded-lg text-xs bg-slate-100 dark:bg-slate-800"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-brand-600 text-white"
              >
                保存规则
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
