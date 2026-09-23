import { DisplayMode } from "@/src/store/settingStore";

export const POPUP_ENTRY_PATH = "popup.html";

const LOG_PREFIX = "[jira-notifier][display-mode]";

interface ISidePanelApi {
  open?: (options: { windowId: number }) => Promise<void>;
  setPanelBehavior?: (behavior: {
    openPanelOnActionClick: boolean;
  }) => Promise<void>;
}

function getSidePanelApi(): ISidePanelApi | null {
  if (typeof browser === "undefined") return null;

  return (browser as unknown as { sidePanel?: ISidePanelApi }).sidePanel ?? null;
}

export function isSidePanelSupported() {
  const sidePanel = getSidePanelApi();

  return Boolean(sidePanel?.setPanelBehavior);
}

/**
 * 应用扩展显示方式：
 * - 弹窗模式：恢复 action 弹窗，关闭"点击图标开关侧边栏"
 * - 侧边栏模式：禁用 action 弹窗（点击图标触发 action.onClicked），
 *   改为点击图标开关侧边栏
 */
export async function applyDisplayMode(mode: DisplayMode) {
  const sidePanel = getSidePanelApi();
  const useSidePanel =
    mode === DisplayMode.SidePanel && Boolean(sidePanel?.setPanelBehavior);

  try {
    await browser.action.setPopup({
      popup: useSidePanel ? "" : POPUP_ENTRY_PATH,
    });
  } catch (error) {
    console.error(`${LOG_PREFIX} setPopup failed`, error);
  }

  if (!sidePanel?.setPanelBehavior) return;

  try {
    await sidePanel.setPanelBehavior({ openPanelOnActionClick: useSidePanel });
  } catch (error) {
    console.error(`${LOG_PREFIX} setPanelBehavior failed`, error);
  }
}

/**
 * 尽力打开侧边栏。Chrome 要求 sidePanel.open 在用户手势内调用，
 * 失败（非手势、版本过低等）时静默返回 false，由调用方给出文字提示。
 */
export async function openSidePanelBestEffort(windowId?: number) {
  const sidePanel = getSidePanelApi();
  if (!sidePanel?.open) return false;

  const openPanel = sidePanel.open.bind(sidePanel);

  try {
    // 传入 windowId 时同步调用，尽量保住用户手势
    if (windowId !== undefined) {
      await openPanel({ windowId });
      return true;
    }

    const currentWindow = await browser.windows.getCurrent();
    if (currentWindow.id === undefined) return false;

    await openPanel({ windowId: currentWindow.id });
    return true;
  } catch (error) {
    console.warn(`${LOG_PREFIX} open side panel failed`, error);
    return false;
  }
}
