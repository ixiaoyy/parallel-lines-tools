import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ToolContent from './ToolContent';
import { CustomSnackBarContext } from '../contexts/CustomSnackBarContext';

vi.mock('./ToolOptions', () => ({ default: () => null }));
vi.mock('./ToolInputAndResult', () => ({ default: () => null }));
vi.mock('./examples/ToolExamples', () => ({ default: () => null }));

afterEach(cleanup);

describe('tool error boundary', () => {
  it.each(['sync', 'async'] as const)(
    'displays a %s failure once through the existing notification boundary',
    async (mode) => {
      const showSnackBar = vi.fn();
      const failure = new Error('Localized tool failure');
      const compute = vi.fn(() => {
        if (mode === 'async') return Promise.reject(failure);
        throw failure;
      });
      render(
        <CustomSnackBarContext.Provider value={{ showSnackBar }}>
          <ToolContent
            title="Tool"
            initialValues={{}}
            getGroups={null}
            compute={compute}
          />
        </CustomSnackBarContext.Provider>
      );
      await waitFor(() =>
        expect(showSnackBar).toHaveBeenCalledWith(failure.message, 'error')
      );
      expect(showSnackBar).toHaveBeenCalledTimes(1);
      expect(compute).toHaveBeenCalledTimes(1);
    }
  );

  it('keeps successful synchronous computation unchanged', async () => {
    const showSnackBar = vi.fn();
    const compute = vi.fn();
    render(
      <CustomSnackBarContext.Provider value={{ showSnackBar }}>
        <ToolContent
          title="Tool"
          initialValues={{ precision: 2 }}
          input="1.25"
          getGroups={null}
          compute={compute}
        />
      </CustomSnackBarContext.Provider>
    );
    await waitFor(() =>
      expect(compute).toHaveBeenCalledWith({ precision: 2 }, '1.25')
    );
    expect(showSnackBar).not.toHaveBeenCalled();
  });
});
