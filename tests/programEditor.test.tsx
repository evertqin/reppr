import { afterEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ProgramEditor } from '../src/features/program/ProgramEditor';
import { useEditions } from '../src/features/program/editionStore';
import { starter, fragment } from '../src/features/program/programExchange';
const show = (url = '/program/editor') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <ProgramEditor />
    </MemoryRouter>,
  );
afterEach(() => {
  cleanup();
  useEditions.setState({ versions: [], active: null });
});
it('editing does not mutate the starter; cancelling does not save', () => {
  show();
  fireEvent.change(screen.getByLabelText('Revision name'), { target: { value: 'discard' } });
  fireEvent.click(screen.getByText('Cancel and return'));
  expect(useEditions.getState().versions).toHaveLength(0);
  expect(starter.name).not.toBe('discard');
});
it('saves only a valid named revision', () => {
  show();
  fireEvent.change(screen.getByLabelText('Revision name'), { target: { value: 'Sunday block' } });
  fireEvent.click(screen.getAllByRole('button', { name: 'Move down' })[0]);
  fireEvent.click(screen.getByText('Save new revision'));
  expect(useEditions.getState().versions[0].name).toBe('Sunday block');
  expect(useEditions.getState().versions[0].days[0].exercises[0]).toEqual(
    starter.days[0].exercises[1],
  );
});
it('previews transfers before saving and rejects invalid input without modifying state', () => {
  show('/program/import?plan=bad');
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(useEditions.getState().versions).toHaveLength(0);
  cleanup();
  show(fragment({ ...starter, programId: 'trial' }).slice(1));
  expect(screen.getByText('Import preview')).toBeTruthy();
  expect(useEditions.getState().versions).toHaveLength(0);
  fireEvent.click(screen.getByText('Import and activate'));
  expect(useEditions.getState().active).toBe('trial:1');
});
