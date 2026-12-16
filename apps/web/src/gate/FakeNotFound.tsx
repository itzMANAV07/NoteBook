export interface FakeNotFoundProps {
  readonly onContinue: () => void;
}

export function FakeNotFound({ onContinue }: FakeNotFoundProps) {
  return (
    <>
      <div className="gate-center">
        <h1 className="gate-code">404</h1>
        <p className="gate-message">This page could not be found.</p>
      </div>

      <button type="button" className="gate-continue" onClick={onContinue}>
        continue
      </button>
    </>
  );
}
