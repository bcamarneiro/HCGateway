// Design tokens for the "Home" look: a white house with a heart on a
// blue-violet ground. Sizes are in dp.

const colors = {
  ground: '#3B3FD8',
  paper: '#F3F2FF',
  ink: '#1B1A3A',
  muted: '#55548A',
  chip: '#E3E2FA',
  line: '#ECEBFB',
  card: '#FFFFFF',
  heart: '#FF6F91',
  dot: '#FF8FA8',
  switchOff: '#C9C8DE',
  // Deep raspberry for problem text and problem dots: 7.2:1 on card, 6.5:1 on paper.
  problem: '#A8174E',
  // muted at 70 % opacity, for input placeholders
  placeholder: 'rgba(85, 84, 138, 0.7)',
};

// One family per weight, picked by file name. Never combine these with
// fontWeight: Android would synthesize a bold on top of the real one.
const fonts = {
  regular: 'Rubik-Regular',
  medium: 'Rubik-Medium',
  semiBold: 'Rubik-SemiBold',
};

const tabularNums = ['tabular-nums'];

const space = {
  screen: 16,
};

const radius = {
  card: 30,
  button: 25,
  group: 22,
  chip: 18,
};

const size = {
  buttonHeight: 50,
  touch: 44,
};

module.exports = { colors, fonts, tabularNums, space, radius, size };
