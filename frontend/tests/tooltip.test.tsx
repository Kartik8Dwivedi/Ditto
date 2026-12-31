import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Tooltip } from '@/components/ui/tooltip';

describe('Tooltip', () => {
  it('Escape dismisses it while focus stays on the trigger', () => {
    render(
      <Tooltip label="Helpful detail">
        <span>Trigger</span>
      </Tooltip>,
    );

    const tooltip = screen.getByRole('tooltip');
    const trigger = tooltip.parentElement;
    if (!trigger) throw new Error('tooltip has no trigger wrapper');

    // aria-describedby on the trigger resolves to this tooltip.
    expect(trigger.getAttribute('aria-describedby')).toBe(tooltip.id);
    expect(tooltip.id).not.toBe('');

    trigger.focus();
    expect(document.activeElement).toBe(trigger);
    expect(tooltip.className).toContain('group-focus/tip:opacity-100');
    expect(tooltip.className).toContain('group-hover/tip:opacity-100');

    fireEvent.keyDown(trigger, { key: 'Escape' });

    // Dismissed: neither hover nor focus can show it now, and focus did not move.
    expect(tooltip.className).not.toContain('group-focus/tip:opacity-100');
    expect(tooltip.className).not.toContain('group-hover/tip:opacity-100');
    expect(document.activeElement).toBe(trigger);
  });

  it('shows again after focus leaves and returns', () => {
    render(
      <Tooltip label="Helpful detail">
        <span>Trigger</span>
      </Tooltip>,
    );

    const tooltip = screen.getByRole('tooltip');
    const trigger = tooltip.parentElement;
    if (!trigger) throw new Error('tooltip has no trigger wrapper');

    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(tooltip.className).not.toContain('group-focus/tip:opacity-100');

    fireEvent.blur(trigger);
    trigger.focus();
    expect(tooltip.className).toContain('group-focus/tip:opacity-100');
  });

  it('stays dismissed on blur while still hovered, resets when hover ends', () => {
    render(
      <Tooltip label="Helpful detail">
        <span>Trigger</span>
      </Tooltip>,
    );
    const tooltip = screen.getByRole('tooltip');
    const trigger = tooltip.parentElement;
    if (!trigger) throw new Error('tooltip has no trigger wrapper');

    fireEvent.mouseEnter(trigger);
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(tooltip.className).not.toContain('group-hover/tip:opacity-100');

    fireEvent.blur(trigger);
    expect(tooltip.className).not.toContain('group-hover/tip:opacity-100');

    fireEvent.mouseLeave(trigger);
    expect(tooltip.className).toContain('group-hover/tip:opacity-100');
  });

  it('stays dismissed on mouse leave while still focused, resets on blur', () => {
    render(
      <Tooltip label="Helpful detail">
        <span>Trigger</span>
      </Tooltip>,
    );
    const tooltip = screen.getByRole('tooltip');
    const trigger = tooltip.parentElement;
    if (!trigger) throw new Error('tooltip has no trigger wrapper');

    trigger.focus();
    fireEvent.mouseEnter(trigger);
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(tooltip.className).not.toContain('group-focus/tip:opacity-100');

    fireEvent.mouseLeave(trigger);
    expect(tooltip.className).not.toContain('group-focus/tip:opacity-100');

    fireEvent.blur(trigger);
    expect(tooltip.className).toContain('group-focus/tip:opacity-100');
  });

  it('Escape dismisses a hover-only tooltip via the document listener', () => {
    render(
      <Tooltip label="Helpful detail">
        <span>Trigger</span>
      </Tooltip>,
    );
    const tooltip = screen.getByRole('tooltip');
    const trigger = tooltip.parentElement;
    if (!trigger) throw new Error('tooltip has no trigger wrapper');

    fireEvent.mouseEnter(trigger);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tooltip.className).not.toContain('group-hover/tip:opacity-100');

    fireEvent.mouseLeave(trigger);
    expect(tooltip.className).toContain('group-hover/tip:opacity-100');
  });
});
