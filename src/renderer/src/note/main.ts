import { createApp } from 'vue'
import '../assets/main.css'
import FloatingNoteApp from './FloatingNoteApp.vue'
import { useTheme } from '../composables/useTheme'

const app = createApp(FloatingNoteApp)
app.mount('#app')
void useTheme().initTheme()
