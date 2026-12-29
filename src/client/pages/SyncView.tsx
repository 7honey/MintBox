import React, { useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Download,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  Wifi,
} from 'lucide-react';
import { api, isStandaloneAndroid } from '../api';
import { ChibiMascot, CuteNavIcon } from '../components/CuteIcons';
import { WebDavSyncConfig } from '../../shared/types';

interface SyncViewProps {
  lanUrls: string[];
  initialWebDav?: WebDavSyncConfig;
  onSyncCompleted: () => void;
}

const PEER_URL_KEY = 'kazetv_last_peer_sync_url';

export const SyncView: React.FC<SyncViewProps> = ({
  lanUrls,
  initialWebDav,
  onSyncCompleted,
}) => {
  // 1. LAN Windows <-> Android Bidirectional Peer Sync
  const [peerUrl, setPeerUrl] = useState(
    () => localStorage.getItem(PEER_URL_KEY) || ''
  );
  const [peerCode, setPeerCode] = useState('');
  const [peerSyncing, setPeerSyncing] = useState(false);
  const [peerMsg, setPeerMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const [copiedUrl, setCopiedUrl] = useState('');

  // 2. WebDAV Cross-Network Cloud Sync (Jianguoyun / Alist / NAS)
  const [wdEnabled, setWdEnabled] = useState(initialWebDav?.enabled ?? false);
  const [wdUrl, setWdUrl] = useState(
    initialWebDav?.serverUrl || 'https://dav.jianguoyun.com/dav/'
  );
  const [wdUser, setWdUser] = useState(initialWebDav?.username || '');
  const [wdPass, setWdPass] = useState('');
  const [wdPath, setWdPath] = useState(
    initialWebDav?.remotePath || 'kazetv-sync.json'
  );
  const [wdAuto, setWdAuto] = useState(initialWebDav?.autoSync ?? false);
  const [wdLastSync, setWdLastSync] = useState(initialWebDav?.lastSyncAt || '');
  const [wdBusy, setWdBusy] = useState(false);
  const [wdMsg, setWdMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // 3. File Snapshot Backup/Import
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileMsg, setFileMsg] = useState('');

  const handlePeerSync = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!peerUrl.trim()) return;
    localStorage.setItem(PEER_URL_KEY, peerUrl.trim());
    setPeerSyncing(true);
    setPeerMsg(null);
    try {
      const res = await api.peerSyncWithDevice(peerUrl.trim(), peerCode.trim());
      setPeerMsg({
        ok: true,
        text: `双向智能合并完成！两端现已同步为：${res.stats.favoritesTotal} 条收藏 · ${res.stats.historyTotal} 条观看进度 · ${res.stats.sourcesTotal} 个影视源`,
      });
      onSyncCompleted();
    } catch (err: any) {
      setPeerMsg({
        ok: false,
        text: err?.message || '同步失败，请确认手机与 Windows 电脑在同一 Wi-Fi 下且电脑端 MintBox 已打开',
      });
    } finally {
      setPeerSyncing(false);
    }
  };

  const buildWdPayload = (): Partial<WebDavSyncConfig> => ({
    enabled: wdEnabled,
    serverUrl: wdUrl.trim(),
    username: wdUser.trim(),
    ...(wdPass ? { password: wdPass } : {}),
    remotePath: wdPath.trim() || 'kazetv-sync.json',
    autoSync: wdAuto,
  });

  const handleSaveWebDav = async () => {
    setWdBusy(true);
    setWdMsg(null);
    try {
      await api.saveWebDavConfig(buildWdPayload());
      setWdPass('');
      setWdMsg({ ok: true, text: 'WebDAV 同步配置已安全保存 ✓' });
    } catch (err: any) {
      setWdMsg({ ok: false, text: err?.message || '保存失败' });
    } finally {
      setWdBusy(false);
    }
  };

  const handleTestWebDav = async () => {
    setWdBusy(true);
    setWdMsg(null);
    try {
      const res = await api.testWebDav(buildWdPayload());
      setWdMsg({ ok: res.ok, text: res.message });
    } catch (err: any) {
      setWdMsg({ ok: false, text: err?.message || '测试失败' });
    } finally {
      setWdBusy(false);
    }
  };

  const handleRunWebDav = async (action: 'merge' | 'push' | 'pull') => {
    setWdBusy(true);
    setWdMsg(null);
    try {
      const res = await api.syncWebDav(action, {
        ...buildWdPayload(),
        enabled: true,
      });
      setWdEnabled(true);
      setWdPass('');
      setWdLastSync(res.stats.syncedAt);
      const label =
        action === 'merge'
          ? '智能双向同步成功'
          : action === 'push'
          ? '已覆盖上传至云端'
          : '已从云端拉取恢复';
      setWdMsg({
        ok: true,
        text: `${label}！当前共有 ${res.stats.favoritesTotal} 条收藏 · ${res.stats.historyTotal} 条观看记录 · ${res.stats.sourcesTotal} 个数据源`,
      });
      onSyncCompleted();
    } catch (err: any) {
      setWdMsg({ ok: false, text: err?.message || 'WebDAV 同步失败' });
    } finally {
      setWdBusy(false);
    }
  };

  const handleExportSnapshotFile = async () => {
    const res = await api.exportSync();
    const blob = new Blob([JSON.stringify(res.snapshot, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mintbox-sync-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFileMsg('已导出完整同步备份文件 ✓');
  };

  const handleImportSnapshotFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      const res = await api.importSync(parsed, 'merge');
      setFileMsg(
        `快照合并成功！当前共 ${res.stats.favoritesTotal} 条收藏 · ${res.stats.historyTotal} 条观看进度 · ${res.stats.sourcesTotal} 个源`
      );
      onSyncCompleted();
    } catch (err: any) {
      setFileMsg(`导入失败：${err?.message || '文件格式不正确'}`);
    } finally {
      e.target.value = '';
    }
  };

  const onAndroid = isStandaloneAndroid();

  return (
    <div className="space-y-6 pb-12">
      {/* Clean Overview Banner */}
      <div className="p-5 rounded-3xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] shadow-sm flex items-center gap-3.5">
        <ChibiMascot variant="avatar" className="w-14 h-14 shrink-0 ring-2 ring-brand-100 hidden sm:block" />
        <div className="space-y-1.5">
          <h1 className="text-lg font-bold flex items-center gap-2 text-slate-800 dark:text-slate-100">
            <CuteNavIcon name="sync" className="w-6 h-6" />
            Windows · 安卓 · iOS 多端无缝同步中心
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            自动智能合并两端（Windows 电脑、Android 手机、iPhone / iPad）的
            <b className="text-brand-700 dark:text-brand-300 mx-1">
              追剧收藏、精确到秒的观看进度、好友档案、安利墙与自定义规则/影视源
            </b>
            ，保留最新观影进度，绝不互相覆盖丢失！
          </p>
        </div>
      </div>

      {/* Mode 1: LAN Direct Sync (Zero Cloud Account Needed!) */}
      <section className="p-5 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] shadow-sm space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Wifi className="w-5 h-5 text-brand-600" />
              方式一：Windows ↔ 安卓局域网一键互传同步（免注册账号）
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              手机与电脑连接同一个 Wi-Fi 时，打开 Windows 版 MintBox，手机填入下方电脑同步地址即可 1 秒双向合并两端记录
            </p>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 text-[11px] font-semibold">
            {onAndroid ? (
              <>
                <Smartphone className="w-3.5 h-3.5" /> 当前为安卓手机端
              </>
            ) : (
              <>
                <Laptop className="w-3.5 h-3.5" /> 当前为桌面 / 服务端
              </>
            )}
          </span>
        </div>

        {/* Show this PC's LAN Sync Address so Android phone can type it in */}
        {!onAndroid && lanUrls.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#f4fbf7] dark:bg-brand-950/30 border border-[#cce8d8] dark:border-brand-800/50 space-y-2">
            <div className="text-xs font-semibold text-brand-800 dark:text-brand-200">
              本机局域网同步地址（在安卓手机 MintBox 的「多端同步」中输入此地址即可互相同步）：
            </div>
            <div className="flex flex-wrap gap-2">
              {lanUrls.map((u) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(u);
                    setCopiedUrl(u);
                    window.setTimeout(() => setCopiedUrl(''), 1800);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-brand-200 dark:border-brand-800 text-xs font-mono font-semibold text-brand-700 dark:text-brand-300 hover:border-brand-500"
                >
                  <span>{u}</span>
                  {copiedUrl === u ? (
                    <Check className="w-3.5 h-3.5 text-brand-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Peer Sync Form */}
        <form onSubmit={handlePeerSync} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={peerUrl}
              onChange={(e) => setPeerUrl(e.target.value)}
              placeholder="输入对端电脑的局域网地址，例如：http://192.168.1.8:3090"
              className="md:col-span-7 px-3.5 py-2.5 rounded-xl text-xs bg-[#f4fbf7] dark:bg-slate-800 border border-[#dcefe4] dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
            <input
              type="text"
              value={peerCode}
              onChange={(e) => setPeerCode(e.target.value)}
              placeholder="访问口令（未设置留空）"
              className="md:col-span-3 px-3.5 py-2.5 rounded-xl text-xs bg-[#f4fbf7] dark:bg-slate-800 border border-[#dcefe4] dark:border-slate-700 focus:outline-none"
            />
            <button
              type="submit"
              disabled={peerSyncing || !peerUrl.trim()}
              className="md:col-span-2 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-xs font-semibold shadow-sm"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${peerSyncing ? 'animate-spin' : ''}`}
              />
              立即双向同步
            </button>
          </div>

          {peerMsg && (
            <p
              className={`text-xs font-medium ${
                peerMsg.ok ? 'text-brand-600 dark:text-brand-400' : 'text-rose-500'
              }`}
            >
              {peerMsg.text}
            </p>
          )}
        </form>
      </section>

      {/* Mode 2: WebDAV Cloud Auto-Sync (Jianguoyun / Alist / NAS — Works Across Internet!) */}
      <section className="p-5 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] shadow-sm space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <Cloud className="w-5 h-5 text-brand-500" />
              方式二：WebDAV 云端跨网同步（推荐国内坚果云 / Alist / NAS）
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              在 Windows 电脑与安卓手机填入相同的 WebDAV 配置后，即使出门用 5G 流量也能自动接力追剧追番进度
            </p>
          </div>
          {wdLastSync && (
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300">
              上次同步：{new Date(wdLastSync).toLocaleString('zh-CN')}
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div>
            <label className="block text-slate-500 mb-1">WebDAV 服务器地址</label>
            <input
              type="text"
              value={wdUrl}
              onChange={(e) => setWdUrl(e.target.value)}
              placeholder="https://dav.jianguoyun.com/dav/"
              className="w-full px-3.5 py-2 rounded-xl bg-[#f4fbf7] dark:bg-slate-800 border border-[#dcefe4] dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">云端同步文件路径</label>
            <input
              type="text"
              value={wdPath}
              onChange={(e) => setWdPath(e.target.value)}
              placeholder="kazetv-sync.json"
              className="w-full px-3.5 py-2 rounded-xl bg-[#f4fbf7] dark:bg-slate-800 border border-[#dcefe4] dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">WebDAV 账号（邮箱/用户名）</label>
            <input
              type="text"
              value={wdUser}
              onChange={(e) => setWdUser(e.target.value)}
              placeholder="例如坚果云登录邮箱"
              className="w-full px-3.5 py-2 rounded-xl bg-[#f4fbf7] dark:bg-slate-800 border border-[#dcefe4] dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
          </div>
          <div>
            <label className="block text-slate-500 mb-1">
              应用专用密码{initialWebDav?.hasPassword ? '（已保存，留空不修改）' : ''}
            </label>
            <input
              type="password"
              value={wdPass}
              onChange={(e) => setWdPass(e.target.value)}
              placeholder={
                initialWebDav?.hasPassword ? '••••••••（留空沿用已保存密码）' : '输入应用授权密码'
              }
              className="w-full px-3.5 py-2 rounded-xl bg-[#f4fbf7] dark:bg-slate-800 border border-[#dcefe4] dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-200"
            />
          </div>
        </div>

        <label className="flex items-center justify-between py-1 text-xs cursor-pointer">
          <span className="text-slate-600 dark:text-slate-300">
            开启自动后台云同步（每次收藏或更新观看进度后自动同步至 WebDAV）
          </span>
          <input
            type="checkbox"
            checked={wdAuto}
            onChange={(e) => {
              setWdAuto(e.target.checked);
              if (e.target.checked) setWdEnabled(true);
            }}
            className="accent-brand-600 w-4 h-4"
          />
        </label>

        {wdMsg && (
          <div
            className={`px-3.5 py-2 rounded-xl text-xs font-medium ${
              wdMsg.ok
                ? 'bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300'
                : 'bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400'
            }`}
          >
            {wdMsg.text}
          </div>
        )}

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={wdBusy}
            onClick={() => handleRunWebDav('merge')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-brand-500 hover:bg-brand-600 disabled:opacity-50 text-white text-xs font-semibold shadow-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${wdBusy ? 'animate-spin' : ''}`} />
            立即双向智能同步
          </button>

          <button
            type="button"
            disabled={wdBusy}
            onClick={handleTestWebDav}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 text-xs font-semibold hover:bg-brand-100"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            测试连接
          </button>

          <button
            type="button"
            disabled={wdBusy}
            onClick={handleSaveWebDav}
            className="px-3.5 py-2 rounded-xl bg-[#f4fbf7] dark:bg-slate-800 border border-[#dcefe4] dark:border-slate-700 text-xs font-medium"
          >
            仅保存配置
          </button>

          <button
            type="button"
            disabled={wdBusy}
            onClick={() => handleRunWebDav('push')}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs text-slate-500 hover:text-brand-600"
            title="以本机为准覆盖上传到云端"
          >
            <CloudUpload className="w-3.5 h-3.5" />
            上传覆盖云端
          </button>

          <button
            type="button"
            disabled={wdBusy}
            onClick={() => handleRunWebDav('pull')}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs text-slate-500 hover:text-brand-600"
            title="以云端为准拉取覆盖本机"
          >
            <CloudDownload className="w-3.5 h-3.5" />
            从云端拉取
          </button>
        </div>
      </section>

      {/* Mode 3: Offline Snapshot File Backup / Import */}
      <section className="p-5 rounded-2xl bg-white dark:bg-[#111c16] border border-[#dcefe4] dark:border-[#1f3328] shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-sm font-bold">方式三：同步快照文件导入 / 导出（离线备份）</h2>
          <p className="text-xs text-slate-500">
            将所有收藏、观看历史与自定义规则打包为一个 JSON 文件，通过微信/QQ传给手机或电脑直接导入合并
          </p>
          {fileMsg && (
            <p className="text-xs text-brand-600 dark:text-brand-400 font-medium pt-0.5">
              {fileMsg}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportSnapshotFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={handleExportSnapshotFile}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-brand-50 dark:bg-brand-900/30 text-brand-700 dark:text-brand-300 text-xs font-semibold hover:bg-brand-100"
          >
            <Download className="w-3.5 h-3.5" />
            导出快照文件
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#f4fbf7] dark:bg-slate-800 border border-[#dcefe4] dark:border-slate-700 text-xs font-semibold hover:border-brand-500"
          >
            <Upload className="w-3.5 h-3.5" />
            导入合并快照
          </button>
        </div>
      </section>
    </div>
  );
};
