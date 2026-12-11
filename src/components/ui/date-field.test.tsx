import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DateField, vietnamToday } from './date-field';
import { MonthField } from './month-field';
afterEach(() => { cleanup(); vi.useRealTimers(); });
describe('app calendar', () => {
  it('opens from the entire date button and chooses an older day without showPicker', () => {
    const change = vi.fn();
    render(<DateField value="2026-12-11" onChange={change} placeholder="Chọn ngày" />);
    fireEvent.click(screen.getByRole('button', { name: 'Chọn ngày' }));
    expect(screen.getByRole('dialog', { name: 'Chọn ngày' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: '05/12/2026' }));
    expect(change).toHaveBeenCalledWith('2026-12-05');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('navigates year boundaries and leap days', () => {
    const change = vi.fn(); render(<DateField value="2026-01-01" onChange={change} />);
    fireEvent.click(screen.getByRole('button', { name: 'dd/mm/yyyy' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tháng trước' }));
    expect(screen.getByRole('button', { name: '31/12/2025' })).toBeEnabled();
    fireEvent.change(screen.getByLabelText('Năm trong lịch'), { target: { value: '2024' } });
    fireEvent.change(screen.getByLabelText('Tháng trong lịch'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: '29/02/2024' }));
    expect(change).toHaveBeenCalledWith('2024-02-29');
  });
  it('honors minimum date and disabled fields', () => {
    const { rerender } = render(<DateField value="2026-12-11" min="2026-12-10" onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'dd/mm/yyyy' }));
    expect(screen.getByRole('button', { name: '09/12/2026' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '10/12/2026' })).toBeEnabled();
    rerender(<DateField value="2026-12-11" disabled onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'dd/mm/yyyy' })).toBeDisabled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('closes on Escape and outside click', () => {
    render(<DateField value="2026-12-11" onChange={vi.fn()} />);
    const button = screen.getByRole('button', { name: 'dd/mm/yyyy' });
    fireEvent.click(button); fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(button).toHaveFocus();
    fireEvent.click(button); fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('uses Vietnam day rather than UTC near midnight', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-10T18:00:00Z'));
    expect(vietnamToday()).toBe('2026-12-11');
  });
});
describe('month selector', () => {
  it('changes month and year independently with native selects', () => {
    const change = vi.fn(); render(<MonthField value="2026-12" onChange={change} />);
    fireEvent.change(screen.getByLabelText('Chọn tháng cần xem'), { target: { value: '05' } });
    expect(change).toHaveBeenCalledWith('2026-05');
    fireEvent.change(screen.getByLabelText('Chọn năm cần xem'), { target: { value: '2025' } });
    expect(change).toHaveBeenCalledWith('2025-12');
  });
});
