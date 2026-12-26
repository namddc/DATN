import React from 'react';

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('[UI ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 xuan-canvas">
          <div className="max-w-md w-full luminous-card rounded-3xl p-7 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-2xl seal-stamp text-white flex items-center justify-center font-serifhan text-2xl font-bold">
              汉
            </div>
            <h1 className="text-lg font-extrabold text-ink">Trang tạm thời gặp sự cố hiển thị</h1>
            <p className="text-xs text-muted leading-relaxed">
              Dữ liệu học tập của bạn vẫn được giữ nguyên an toàn. Hãy bấm tải lại để tiếp tục học.
            </p>
            <div className="flex justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2.5 rounded-xl seal-stamp text-white text-xs font-bold shadow-md"
              >
                Tải lại trang
              </button>
              <a
                href="/dashboard"
                className="px-4 py-2.5 rounded-xl bg-white border border-black/10 text-xs font-bold text-ink"
              >
                Về Tổng quan
              </a>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
