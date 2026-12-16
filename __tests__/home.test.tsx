import { render, screen } from '@testing-library/react-native';

import HomeScreen from '@/app/index';

it('renders the app title', async () => {
  await render(<HomeScreen />);
  expect(screen.getByRole('header', { name: 'UniTrack' })).toBeTruthy();
});
