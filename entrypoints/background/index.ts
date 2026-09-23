import { useJiraStore } from "@/src/store/jiraStore";
import {
  NEXT_CHECK_AT_STORAGE_KEY,
  normalizeDisplayMode,
  useSettingStore,
} from "@/src/store/settingStore";
import {
  applyDisplayMode,
  isSidePanelSupported,
  openSidePanelBestEffort,
} from "@/src/utils/common/displayMode";
import {
  clearNotificationIssueKey,
  handleNotificationClick,
  jiraHelper,
} from "@/src/utils/common/jiraClient";
import { registerBackgroundService } from "@/src/utils/common/proxyService";

const JIRA_CHECK_ALARM_NAME = "jira-notifier-check";
const LOG_PREFIX = "[jira-notifier][debug]";

function getJiraSetupURL() {
  return browser.runtime.getURL("/popup.html#/setting?setup=jira");
}

async function hydrateStores() {
  await Promise.all([
    useJiraStore.persist.rehydrate(),
    useSettingStore.persist.rehydrate(),
  ]);
}

async function openJiraSetupPageOnInstall(
  details: Browser.runtime.InstalledDetails,
) {
  if (details.reason !== "install") return;

  try {
    await useSettingStore.persist.rehydrate();

    if (useSettingStore.getState().serverURL.trim()) return;

    await browser.tabs.create({
      active: true,
      url: getJiraSetupURL(),
    });
  } catch (error) {
    console.error("[jira-notifier] open setup page failed:", error);
  }
}

async function taskRun() {
  try {
    const settingState = useSettingStore.getState();
    const jiraState = useJiraStore.getState();
    console.log(`${LOG_PREFIX} taskRun:start`, {
      hasCheckedIssueBaseline: jiraState.hasCheckedIssueBaseline,
      isOpen: settingState.isOpen,
      lastCheckedIssueKeys: jiraState.lastCheckedIssueKeys,
      notifyType: settingState.notifyType,
      previousCount: jiraState.count,
    });

    await jiraHelper.refreshUserInfo();

    if (!jiraHelper.checkLogin()) {
      console.log(`${LOG_PREFIX} taskRun:skip-not-login`);
      return;
    }

    await jiraHelper.getAllUnresolvedIssues({ shouldNotify: true });
    console.log(`${LOG_PREFIX} taskRun:done`, {
      count: useJiraStore.getState().count,
      lastCheckAddedIssueKeys: useJiraStore.getState().lastCheckAddedIssueKeys,
      lastNotificationIssueKeys:
        useJiraStore.getState().lastNotificationIssueKeys,
    });
  } catch (error) {
    useJiraStore.setState({
      lastCheckAt: Date.now(),
      lastCheckError: error instanceof Error ? error.message : String(error),
    });
    console.error("[jira-notifier] task error:", error);
  }
}

async function setJob() {
  try {
    await hydrateStores();
    const settingState = useSettingStore.getState();
    const jiraState = useJiraStore.getState();
    console.log(`${LOG_PREFIX} hydrate:done`, {
      count: jiraState.count,
      hasCheckedIssueBaseline: jiraState.hasCheckedIssueBaseline,
      interval: settingState.interval,
      isOpen: settingState.isOpen,
      lastCheckedIssueKeys: jiraState.lastCheckedIssueKeys,
      notifyType: settingState.notifyType,
    });
  } catch (error) {
    console.error("[jira-notifier] hydrate store failed:", error);
  }

  try {
    // 浏览器重启 / Service Worker 冷启动后按持久化设置恢复图标点击行为
    await applyDisplayMode(
      normalizeDisplayMode(useSettingStore.getState().displayMode),
    );
  } catch (error) {
    console.error("[jira-notifier] apply display mode failed:", error);
  }

  const saveNextCheckAt = (interval: number) => {
    browser.storage.local.set({
      [NEXT_CHECK_AT_STORAGE_KEY]: Date.now() + interval * 1000,
    });
  };

  const clear = () => {
    console.log(`${LOG_PREFIX} alarm:clear`);
    browser.alarms.clear(JIRA_CHECK_ALARM_NAME);
    browser.storage.local.remove(NEXT_CHECK_AT_STORAGE_KEY);
  };

  const start = (interval: number) => {
    clear();
    if (interval <= 0) return;

    const periodInMinutes = interval / 60;
    browser.alarms.create(JIRA_CHECK_ALARM_NAME, {
      delayInMinutes: periodInMinutes,
      periodInMinutes,
    });
    saveNextCheckAt(interval);
    console.log(`${LOG_PREFIX} alarm:start`, {
      interval,
      periodInMinutes,
    });
  };

  const resetJobFromSettings = () => {
    const { isOpen, interval } = useSettingStore.getState();
    if (!isOpen) {
      clear();
      return;
    }
    start(interval);
  };

  resetJobFromSettings();
  if (useSettingStore.getState().isOpen) taskRun();

  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== JIRA_CHECK_ALARM_NAME) return;
    console.log(`${LOG_PREFIX} alarm:fire`, { name: alarm.name });

    const { isOpen, interval } = useSettingStore.getState();
    if (!isOpen) {
      clear();
      return;
    }

    saveNextCheckAt(interval);
    taskRun();
  });

  useSettingStore.subscribe(resetJobFromSettings);
  useSettingStore.subscribe((state, prevState) => {
    if (state.displayMode === prevState.displayMode) return;

    void applyDisplayMode(normalizeDisplayMode(state.displayMode));
  });
}

function initBackground() {
  console.log("[jira-notifier] background initialized");

  registerBackgroundService();

  browser.runtime.onInstalled.addListener((details) => {
    void openJiraSetupPageOnInstall(details);
  });

  // 兜底：只有 action 没有配置弹窗（即侧边栏模式）时点击图标才会走到这里，
  // 用这次用户手势打开侧边栏，覆盖 openPanelOnActionClick 尚未生效的场景。
  browser.action.onClicked.addListener((tab) => {
    if (!isSidePanelSupported()) return;

    void openSidePanelBestEffort(tab?.windowId);
  });

  browser.notifications.onClicked.addListener((notifId) => {
    void handleNotificationClick(notifId);
  });
  browser.notifications.onButtonClicked.addListener((notifId) => {
    void handleNotificationClick(notifId);
  });
  browser.notifications.onClosed.addListener((notifId) => {
    void clearNotificationIssueKey(notifId);
  });
}

export default defineBackground({
  type: "module",
  main() {
    initBackground();
    void setJob();
  },
});
