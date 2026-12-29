import React from 'react';
import { Image, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { colors, fonts, radius, space } from './theme';
import { Group, PrimaryButton, Row, ThemedSwitch } from './parts';

export default function LoginScreen({
  apiBase,
  sentryEnabled,
  onChangeUsername,
  onChangePassword,
  onChangeApiBase,
  onToggleSentry,
  onLogin,
}) {
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.tile}>
        <Image source={require('../assets/way-house.png')} style={styles.house} />
      </View>

      <Text style={styles.headline}>Bring your health data home</Text>
      <Text style={styles.paragraph}>
        Log in to your HCGateway server. New here? Logging in creates your account, if the server allows it.
      </Text>

      <Group style={styles.fields}>
        <TextInput
          accessibilityLabel="Username"
          style={styles.input}
          placeholder="Username"
          placeholderTextColor={colors.placeholder}
          underlineColorAndroid="transparent"
          autoCapitalize="none"
          autoCorrect={false}
          onChangeText={onChangeUsername}
        />
        <TextInput
          accessibilityLabel="Password"
          style={[styles.input, styles.inputDivider]}
          placeholder="Password"
          placeholderTextColor={colors.placeholder}
          underlineColorAndroid="transparent"
          secureTextEntry={true}
          onChangeText={onChangePassword}
        />
        <TextInput
          accessibilityLabel="Server"
          style={[styles.input, styles.inputDivider]}
          placeholder="Server"
          placeholderTextColor={colors.placeholder}
          underlineColorAndroid="transparent"
          defaultValue={apiBase}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onChangeText={onChangeApiBase}
        />
      </Group>

      <Group style={styles.crash}>
        <Row first label="Send crash reports">
          <ThemedSwitch accessibilityLabel="Send crash reports" value={sentryEnabled} onValueChange={onToggleSentry} />
        </Row>
      </Group>

      <PrimaryButton label="Log in" onPress={onLogin} style={styles.login} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.paper,
  },
  content: {
    paddingHorizontal: space.screen,
    // The status bar is drawn over the app, so the content starts below it.
    paddingTop: (StatusBar.currentHeight || 24) + 40,
    paddingBottom: 28,
  },

  tile: {
    width: 72,
    height: 72,
    borderRadius: radius.group,
    backgroundColor: colors.ground,
    alignItems: 'center',
    justifyContent: 'center',
  },
  house: {
    width: 52,
    height: 48,
  },

  headline: {
    marginTop: 22,
    fontFamily: fonts.semiBold,
    fontSize: 29,
    lineHeight: 33,
    letterSpacing: -0.4,
    color: colors.ink,
  },
  paragraph: {
    marginTop: 8,
    fontFamily: fonts.regular,
    fontSize: 15,
    lineHeight: 21,
    color: colors.muted,
  },

  fields: {
    marginTop: 22,
  },
  input: {
    minHeight: 52,
    paddingVertical: 0,
    paddingHorizontal: 0,
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.ink,
  },
  inputDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },

  crash: {
    marginTop: 14,
  },
  login: {
    marginTop: 18,
  },
});
