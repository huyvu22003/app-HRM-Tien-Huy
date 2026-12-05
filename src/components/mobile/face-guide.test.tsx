import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FaceGuide } from './face-guide';
afterEach(cleanup);
describe('face positioning guide', () => {
  it('scales with the preview instead of a fixed small oval', () => {
    render(<FaceGuide />);
    expect(screen.getByTestId('face-position-guide')).toHaveStyle({ width: '80%', height: '78%', left: '50%', top: '50%', transform: 'translate(-50%, -50%)' });
  });
  it('is a non-interactive visual aid, not a verification control', () => {
    render(<FaceGuide />);
    expect(screen.getByTestId('face-position-guide')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByTestId('face-position-guide')).toHaveClass('pointer-events-none');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
