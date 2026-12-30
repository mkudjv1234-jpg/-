import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = 'حدث خطأ غير متوقع في واجهة التطبيق.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed.error) message = parsed.error;
    } catch {
      if (error.message) message = error.message;
    }
    return { hasError: true, message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-[#08080A] text-[#E6E8EC] flex items-center justify-center p-6"
        >
          <div className="w-full max-w-md border border-[#26262F] bg-[#131318] rounded-2xl p-6 text-center">
            <h1 className="text-lg font-semibold text-[#F1F3F6]">ALSHUKRI PLUS</h1>
            <p className="mt-3 text-sm text-[#8F96A3]">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 px-5 py-2.5 rounded-xl silver-btn text-sm font-semibold"
            >
              إعادة تحميل التطبيق
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
