(function () {
  'use strict';

  // 微信小游戏原生平台能力封装：转发分享、朋友圈、热更新检测、帧率与内存守护
  function canUseWx() {
    return typeof wx !== 'undefined' && wx !== null;
  }

  function captureShareImage(canvas) {
    if (!canvas || typeof canvas.toTempFilePathSync !== 'function') return undefined;
    try {
      const w = canvas.width || 360;
      const h = Math.min(canvas.height || 684, Math.round(w * 0.8));
      return canvas.toTempFilePathSync({
        x: 0,
        y: 0,
        width: w,
        height: h,
        destWidth: 500,
        destHeight: 400
      });
    } catch (_) {
      return undefined;
    }
  }

  function buildSharePayload(getState, customScene) {
    const state = typeof getState === 'function' ? getState() : {};
    const cleared = state.clearedCount || 0;
    const total = state.totalCount || 101;
    let title = '童话绘本像素解谜《救出公主》，转动棋盘救出五位公主！';

    if (customScene && customScene.title) {
      title = customScene.title;
    } else if (state.screen === 'finale') {
      title = `我已在《救出公主》通关全部 ${total} 关，救出五位公主迎接破晓凯旋！`;
    } else if (state.screen === 'play' && state.won && state.levelTitle) {
      title = `成功解开《${state.levelTitle}》！已收录 ${cleared} 件童话像素藏品！`;
    } else if (state.screen === 'play' && state.levelTitle) {
      title = `正在挑战《${state.levelTitle}》，快来看看这盘像素机关怎么破！`;
    } else if (cleared > 0) {
      title = `我在《救出公主》已闯过 ${cleared} 关，收集 ${cleared} 件像素藏品！`;
    }

    const payload = { title };
    const imageUrl = captureShareImage(state.canvas);
    if (imageUrl) payload.imageUrl = imageUrl;
    return payload;
  }

  function initShareMenu(getState) {
    if (!canUseWx()) return;
    try {
      wx.showShareMenu?.({
        withShareTicket: true,
        menus: ['shareAppMessage', 'shareTimeline']
      });
      wx.onShareAppMessage?.(() => buildSharePayload(getState));
      wx.onShareTimeline?.(() => {
        const base = buildSharePayload(getState);
        return { title: base.title };
      });
    } catch (_) {}
  }

  function shareGame(getState, customScene) {
    if (!canUseWx() || typeof wx.shareAppMessage !== 'function') return false;
    try {
      wx.shareAppMessage(buildSharePayload(getState, customScene));
      return true;
    } catch (_) {
      return false;
    }
  }

  function initUpdateManager(canPromptNow) {
    if (!canUseWx() || typeof wx.getUpdateManager !== 'function') return;
    try {
      const updateManager = wx.getUpdateManager();
      if (!updateManager) return;
      let updateReady = false;
      let prompted = false;

      const tryPrompt = () => {
        if (!updateReady || prompted) return;
        if (typeof canPromptNow === 'function' && !canPromptNow()) return;
        prompted = true;
        wx.showModal?.({
          title: '发现新版本',
          content: '新版本已准备就绪，是否立即重启应用更新？',
          confirmText: '立即更新',
          cancelText: '稍后',
          success: (res) => {
            if (res && res.confirm) {
              updateManager.applyUpdate?.();
            } else {
              prompted = false;
            }
          }
        });
      };

      updateManager.onUpdateReady?.(() => {
        updateReady = true;
        tryPrompt();
      });
      updateManager.onUpdateFailed?.(() => {});
      return { tryPrompt };
    } catch (_) {
      return null;
    }
  }

  function initRuntimeGuards({ onLowMemory, onRuntimeError } = {}) {
    if (!canUseWx()) return;
    try {
      wx.setPreferredFramesPerSecond?.(60);
    } catch (_) {}

    try {
      wx.onMemoryWarning?.(() => {
        if (typeof onLowMemory === 'function') onLowMemory();
      });
    } catch (_) {}

    try {
      wx.onError?.((err) => {
        if (typeof onRuntimeError === 'function') onRuntimeError(err);
      });
      wx.onUnhandledRejection?.((res) => {
        if (typeof onRuntimeError === 'function') onRuntimeError(res && res.reason);
      });
    } catch (_) {}
  }

  const api = {
    initShareMenu,
    shareGame,
    initUpdateManager,
    initRuntimeGuards
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (typeof window !== 'undefined') window.WxPlatform = api;
}());
