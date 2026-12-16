const pendingScripts = new Map<string, Promise<void>>();

/** Load an external SDK once; failed loads are evicted so retries work. */
export function loadScript(src: string): Promise<void> {
  const existingPromise = pendingScripts.get(src);
  if (existingPromise) return existingPromise;

  const existingTag = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
  if (existingTag?.dataset.loaded === '1') {
    return Promise.resolve();
  }

  const promise = new Promise<void>((resolve, reject) => {
    const script = existingTag ?? document.createElement('script');
    script.src = src;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      script.dataset.loaded = '1';
      resolve();
    };
    script.onerror = () => {
      pendingScripts.delete(src);
      script.remove();
      reject(new Error('Không tải được SDK của nhà cung cấp (kiểm tra trình chặn quảng cáo hoặc kết nối mạng).'));
    };
    if (!existingTag) document.head.appendChild(script);
  });

  pendingScripts.set(src, promise);
  return promise;
}

let fbInitializedAppId: string | null = null;
let fbReadyPromise: Promise<void> | null = null;

/** Load and initialize the Facebook JS SDK, waiting properly for `window.fbAsyncInit` / `window.FB`. */
export function loadFacebookSdk(appId: string): Promise<void> {
  if (window.FB) {
    if (fbInitializedAppId !== appId) {
      window.FB.init({ appId, cookie: true, xfbml: false, version: 'v19.0' });
      fbInitializedAppId = appId;
    }
    return Promise.resolve();
  }

  if (fbReadyPromise) return fbReadyPromise;

  fbReadyPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      if (!window.FB) return;
      settled = true;
      window.clearInterval(pollTimer);
      window.clearTimeout(timeoutTimer);
      if (fbInitializedAppId !== appId) {
        window.FB.init({ appId, cookie: true, xfbml: false, version: 'v19.0' });
        fbInitializedAppId = appId;
      }
      resolve();
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      window.clearInterval(pollTimer);
      window.clearTimeout(timeoutTimer);
      fbReadyPromise = null;
      reject(new Error(message));
    };

    const prevInit = (window as Window & { fbAsyncInit?: () => void }).fbAsyncInit;
    (window as Window & { fbAsyncInit?: () => void }).fbAsyncInit = () => {
      prevInit?.();
      finish();
    };

    const pollTimer = window.setInterval(() => {
      if (window.FB) finish();
    }, 50);

    const timeoutTimer = window.setTimeout(() => {
      fail('Không tải được Facebook SDK (kiểm tra trình chặn quảng cáo hoặc kết nối mạng).');
    }, 8000);

    loadScript('https://connect.facebook.net/vi_VN/sdk.js')
      .then(() => {
        if (window.FB) finish();
      })
      .catch((error: unknown) => {
        fail(error instanceof Error ? error.message : 'Không tải được Facebook SDK.');
      });
  });

  return fbReadyPromise;
}
