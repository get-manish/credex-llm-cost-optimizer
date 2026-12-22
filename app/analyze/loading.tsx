export default function AnalyzeLoading() {
  return (
    <div
      className="mx-auto max-w-7xl animate-pulse px-4 py-10 sm:px-6 lg:px-8"
      aria-busy="true"
      aria-label="Loading analyzer"
    >
      <div className="h-4 w-36 rounded bg-slate-200" />
      <div className="mt-4 h-10 w-80 max-w-full rounded bg-slate-200" />
      <div className="mt-4 h-5 w-full max-w-2xl rounded bg-slate-200" />
      <div className="mt-8 h-64 rounded-2xl bg-slate-200" />
      <div className="mt-6 h-96 rounded-2xl bg-slate-200" />
    </div>
  );
}
