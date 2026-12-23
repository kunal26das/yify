import type {ReactNode} from 'react';
import {useMemo} from 'react';
import type {ViewProps} from 'react-native';
import {View} from 'react-native';
import {createTheme, ThemeContext, useTheme} from './useTheme';

export interface MediaScopeProps extends ViewProps {
  children: ReactNode;
}

export function MediaScope({dataSet, children, ...rest}: MediaScopeProps) {
  const {accent} = useTheme();
  const theme = useMemo(() => createTheme('dark', accent), [accent]);
  return (
    <ThemeContext.Provider value={theme}>
      <View {...rest} dataSet={{...dataSet, mediaScope: ''}}>{children}</View>
    </ThemeContext.Provider>
  );
}
