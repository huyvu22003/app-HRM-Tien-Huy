/** Visual aid only; does not crop or restrict the face detector input. */
export function FaceGuide() {
  return <div aria-hidden="true" data-testid="face-position-guide"
    className="pointer-events-none absolute rounded-[50%] border-2 border-dashed border-[rgba(150,210,255,0.95)]"
    style={{ width: '80%', height: '78%', left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }}
  />;
}
