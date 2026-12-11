import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CheckinLogScreen } from './checkin-log-screen';
import { fetchCheckins } from '@/lib/api';
vi.mock('@/lib/auth-context', () => ({ useAuth: () => ({ user: { role: 'super', phone: '0937454099' } }) }));
vi.mock('@/components/mobile/attendance', () => ({ MobileCheckIn: () => <div>Chấm thử</div> }));
vi.mock('@/lib/api', () => ({ fetchCheckins: vi.fn().mockImplementation(async (date: string) => ({ date, data: [] })), loadCheckinPhoto: vi.fn() }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it('loads the selected historical day, not just changing a label', async () => {
  render(<CheckinLogScreen />);
  await waitFor(() => expect(fetchCheckins).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'Chọn ngày chấm công' }));
  fireEvent.change(screen.getByLabelText('Năm trong lịch'), { target: { value: '2025' } });
  fireEvent.change(screen.getByLabelText('Tháng trong lịch'), { target: { value: '5' } });
  fireEvent.click(screen.getByRole('button', { name: '07/05/2025' }));
  await waitFor(() => expect(fetchCheckins).toHaveBeenLastCalledWith('2025-05-07'));
  expect(await screen.findByText(/Chưa có lượt chấm công selfie nào ngày 07\/05\/2025/)).toBeVisible();
});
