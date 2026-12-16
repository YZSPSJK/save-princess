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

  // 微信游戏圈按钮控制器：统一管理原生 GameClubButton 的懒创建、坐标同步、脏检查显隐与清理
  function isGameClubSupported() {
    if (!canUseWx() || typeof wx.createGameClubButton !== 'function') return false;
    if (typeof wx.canIUse === 'function') {
      try {
        return Boolean(wx.canIUse('createGameClubButton'));
      } catch (_) {
        return true;
      }
    }
    return true;
  }

  function createGameClubController({ icon = 'green', openlink = '', onTap } = {}) {
    let button = null;
    let visible = false;
    let lastRect = null;
    let lastConfigKey = '';
    let supported = isGameClubSupported();

    function normalizeRect(rect) {
      if (!rect) return null;
      const left = Math.round(rect.left || 0);
      const top = Math.round(rect.top || 0);
      const width = Math.max(1, Math.round(rect.width || 0));
      const height = Math.max(1, Math.round(rect.height || 0));
      return { left, top, width, height };
    }

    function sameRect(a, b) {
      return Boolean(
        a && b
        && a.left === b.left
        && a.top === b.top
        && a.width === b.width
        && a.height === b.height
      );
    }

    function buildButtonOptions(rect, cfg) {
      const mode = cfg.mode === 'text' ? 'text' : 'image';
      const style = {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height
      };
      let opts;
      if (mode === 'text') {
        const fontSize = Math.max(12, Math.round(rect.height * 0.4));
        const borderRadius = Math.max(6, Math.round(rect.height * 0.28));
        Object.assign(style, {
          lineHeight: rect.height,
          backgroundColor: cfg.backgroundColor || '#2ea053',
          borderColor: cfg.borderColor || '#1f7039',
          borderWidth: cfg.borderWidth !== undefined ? cfg.borderWidth : 2,
          borderRadius,
          color: cfg.color || '#ffffff',
          textAlign: 'center',
          fontSize
        });
        opts = {
          type: 'text',
          text: cfg.text || '游戏圈',
          style
        };
      } else if (cfg.image) {
        opts = {
          type: 'image',
          image: cfg.image,
          style
        };
      } else {
        opts = {
          type: 'image',
          icon: cfg.icon || icon,
          style
        };
      }
      const targetLink = cfg.openlink !== undefined ? cfg.openlink : openlink;
      if (targetLink) opts.openlink = targetLink;
      return opts;
    }

    function destroyButtonOnly() {
      visible = false;
      lastRect = null;
      lastConfigKey = '';
      if (!button) return;
      try {
        button.hide?.();
        button.destroy?.();
      } catch (_) {}
      button = null;
    }

    function ensureButton(rect, cfg, configKey) {
      if (button && lastConfigKey === configKey) return true;
      if (button && lastConfigKey !== configKey) {
        destroyButtonOnly();
      }
      if (!supported) return false;
      try {
        const opts = buildButtonOptions(rect, cfg);
        button = wx.createGameClubButton(opts);
        if (!button) {
          supported = false;
          return false;
        }
        lastRect = rect;
        lastConfigKey = configKey;
        if (typeof onTap === 'function' && typeof button.onTap === 'function') {
          button.onTap((res) => {
            try { onTap(res); } catch (_) {}
          });
        }
        return true;
      } catch (_) {
        button = null;
        lastConfigKey = '';
        supported = false;
        return false;
      }
    }

    function hide() {
      if (!visible) return;
      visible = false;
      if (!button) return;
      try {
        button.hide?.();
      } catch (_) {}
    }

    function sync({
      show = false,
      rect = null,
      mode = 'image',
      icon: customIcon,
      image: customImage = '',
      text = '游戏圈',
      openlink: customOpenlink,
      backgroundColor,
      borderColor,
      color
    } = {}) {
      if (!show || !rect || !supported) {
        hide();
        return false;
      }
      const nextRect = normalizeRect(rect);
      if (!nextRect) {
        hide();
        return false;
      }
      const resolvedMode = mode === 'text' ? 'text' : 'image';
      const resolvedIcon = customIcon || icon;
      const resolvedImage = customImage || '';
      const resolvedLink = customOpenlink !== undefined ? customOpenlink : openlink;
      const cfg = {
        mode: resolvedMode,
        icon: resolvedIcon,
        image: resolvedImage,
        text,
        openlink: resolvedLink,
        backgroundColor,
        borderColor,
        color
      };
      const configKey = resolvedMode === 'text'
        ? `text|${text}|${backgroundColor || ''}|${borderColor || ''}|${color || ''}|${resolvedLink || ''}`
        : (resolvedImage
          ? `imageFile|${resolvedImage}|${resolvedLink || ''}`
          : `image|${resolvedIcon}|${resolvedLink || ''}`);

      if (!ensureButton(nextRect, cfg, configKey)) return false;

      if (!sameRect(lastRect, nextRect)) {
        try {
          if (button.style) {
            button.style.left = nextRect.left;
            button.style.top = nextRect.top;
            button.style.width = nextRect.width;
            button.style.height = nextRect.height;
            if (resolvedMode === 'text') {
              button.style.lineHeight = nextRect.height;
              button.style.fontSize = Math.max(12, Math.round(nextRect.height * 0.4));
              button.style.borderRadius = Math.max(6, Math.round(nextRect.height * 0.28));
            }
          }
          lastRect = nextRect;
        } catch (_) {}
      }

      if (!visible) {
        try {
          button.show?.();
          visible = true;
        } catch (_) {
          visible = false;
          return false;
        }
      }
      return true;
    }

    function destroy() {
      destroyButtonOnly();
    }

    return {
      isSupported: () => supported,
      isVisible: () => visible,
      sync,
      hide,
      destroy
    };
  }

  const api = {
    initShareMenu,
    shareGame,
    initUpdateManager,
    initRuntimeGuards,
    isGameClubSupported,
    createGameClubController
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (typeof window !== 'undefined') window.WxPlatform = api;
}());
