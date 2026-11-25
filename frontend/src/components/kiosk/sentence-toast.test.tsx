import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { SentenceToast } from './sentence-toast'
afterEach(cleanup)
it('shows a non-modal provisional sentence that can be dismissed without sending',()=>{
  render(<SentenceToast update={{phase:'recording',stable:['TÔI'],tentative:['BỤNG-ĐAU'],message:''}} />)
  expect(screen.getByRole('complementary',{name:'Câu dự đoán tạm'})).toBeTruthy()
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByRole('button',{name:/gửi/i})).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Ẩn câu dự đoán tạm'}))
  expect(screen.queryByRole('complementary')).toBeNull()
})
it('does not show stale text after recording finishes',()=>{
  render(<SentenceToast update={{phase:'finished',stable:['BỤNG-ĐAU'],tentative:[],message:''}} />)
  expect(screen.queryByText('Tôi bị đau bụng.')).toBeNull()
})
