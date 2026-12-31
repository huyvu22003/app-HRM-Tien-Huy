import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CheckinLogScreen } from './checkin-log-screen';
import { fetchCheckins, type ApiCheckinRecord } from '@/lib/api';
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


const records = Array.from({ length: 25 }, (_, index) => ({
  id: index + 1, employee_id: index + 1, employee_name: `Nhân viên ${index + 1}`,
  employee_code: String(index + 1).padStart(4, "0"), date: "2026-12-31",
  time_in: "07:30:00", time_out: null, lat: null, lng: null, lat_out: null, lng_out: null,
  photo_key: null, photo_out_key: null, flag_in: index >= 23 ? "suspect" : "match",
  flag_out: null, face_similarity: 0.8, review_status: null,
})) as ApiCheckinRecord[];

it('shows all records across numbered pages and disables boundary navigation', async () => {
  vi.mocked(fetchCheckins).mockResolvedValueOnce({ date: "2026-12-31", data: records });
  render(<CheckinLogScreen />);
  await screen.findByText("Nhân viên 1");
  expect(screen.getAllByRole('row')).toHaveLength(11);
  expect(screen.queryByText("Nhân viên 11")).toBeNull();
  expect(screen.getByRole('button', { name: 'Trang trước' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Trang 2' }));
  expect(screen.getByText("Nhân viên 11")).toBeVisible();
  expect(screen.queryByText("Nhân viên 1")).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
  expect(screen.getByText("Nhân viên 25")).toBeVisible();
  expect(screen.getAllByRole('row')).toHaveLength(6);
  expect(screen.getByRole('button', { name: 'Trang 3' })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: 'Trang sau' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Trang trước' }));
  expect(screen.getByText("Nhân viên 11")).toBeVisible();
});

it('filters the whole day before paging and returns to page one when changing filters or size', async () => {
  vi.mocked(fetchCheckins).mockResolvedValueOnce({ date: "2026-12-31", data: records });
  render(<CheckinLogScreen />);
  await screen.findByText("Nhân viên 1");
  fireEvent.click(screen.getByRole('button', { name: 'Trang 3' }));
  fireEvent.click(screen.getByRole('button', { name: 'Cần xem (2)' }));
  expect(screen.getByText("Nhân viên 24")).toBeVisible();
  expect(screen.getByText("Nhân viên 25")).toBeVisible();
  expect(screen.getByText('Hiển thị 1–2 / 2 lượt · Trang 1/1')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Cần xem (2)' }));
  expect(screen.getByText("Nhân viên 1")).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Trang 3' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Số dòng mỗi trang' }), { target: { value: '20' } });
  expect(screen.getByText('Hiển thị 1–20 / 25 lượt · Trang 1/2')).toBeVisible();
  expect(screen.getAllByRole('row')).toHaveLength(21);
});

it('resets to the first page after changing the selected day', async () => {
  vi.mocked(fetchCheckins).mockResolvedValueOnce({ date: "2026-12-31", data: records });
  render(<CheckinLogScreen />);
  await screen.findByText("Nhân viên 1");
  fireEvent.click(screen.getByRole('button', { name: 'Trang 3' }));
  vi.mocked(fetchCheckins).mockResolvedValueOnce({ date: "2025-05-07", data: records });
  fireEvent.click(screen.getByRole('button', { name: 'Chọn ngày chấm công' }));
  fireEvent.change(screen.getByLabelText('Năm trong lịch'), { target: { value: '2025' } });
  fireEvent.change(screen.getByLabelText('Tháng trong lịch'), { target: { value: '5' } });
  fireEvent.click(screen.getByRole('button', { name: '07/05/2025' }));
  expect(await screen.findByText("Nhân viên 1")).toBeVisible();
  expect(screen.getByRole('button', { name: 'Trang 1' })).toHaveAttribute('aria-current', 'page');
});
