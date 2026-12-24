// 将应用内通用点击组件替换为支持电视遥控焦点的包装组件
const tvTouchablePlugin = ({ types: t }) => ({
  visitor: {
    ImportDeclaration(path, state) {
      if (path.node.source.value !== 'react-native') return
      if (path.node.importKind === 'type') return
      const filename = state.filename || ''
      if (!/[\\/]src[\\/]/.test(filename) || filename.includes('tvTouchables')) return
      const targets = new Set(['TouchableOpacity', 'TouchableHighlight', 'Pressable', 'ScrollView', 'FlatList'])
      const moved = []
      path.node.specifiers = path.node.specifiers.filter((spec) => {
        if (t.isImportSpecifier(spec) && spec.importKind !== 'type' && targets.has(spec.imported.name)) {
          moved.push(spec)
          return false
        }
        return true
      })
      if (!moved.length) return
      path.insertAfter(t.importDeclaration(moved, t.stringLiteral('@/components/tv/tvTouchables')))
      if (!path.node.specifiers.length) path.remove()
    },
  },
})

module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [
    tvTouchablePlugin,
    '@babel/plugin-proposal-export-namespace-from',
    [
      'module-resolver',
      {
        root: ['.'],
        extensions: [
          '.android.ts',
          '.ios.ts',
          '.android.tsx',
          '.ios.tsx',
          '.tsx',
          '.ts',
          '.android.js',
          '.ios.js',
          '.android.jsx',
          '.ios.jsx',
          '.jsx',
          '.js',
          '.json',
        ],
        alias: {
          '@': './src',
          // '@config': './src/config',
          // '@store': './src/store',
          // '@components': './src/components',
          // '@navigation': './src/navigation',
          // '@screens': './src/screens',
          // '@theme': './src/theme',
        },
      },
    ],
  ],
}
