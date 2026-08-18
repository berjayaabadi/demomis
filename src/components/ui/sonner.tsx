import { Toaster as Sonner, type ToasterProps } from 'sonner'
import { CircleCheck, CircleX, Info, TriangleAlert, Loader2 } from 'lucide-react'

export function Toaster({ ...props }: ToasterProps) {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      position="top-right"
      icons={{
        success: <CircleCheck className="w-4 h-4 text-emerald-500" />,
        error:   <CircleX     className="w-4 h-4 text-red-500" />,
        warning: <TriangleAlert className="w-4 h-4 text-amber-500" />,
        info:    <Info        className="w-4 h-4 text-blue-500" />,
        loading: <Loader2     className="w-4 h-4 text-gray-400 animate-spin" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            'group toast group-[.toaster]:bg-white group-[.toaster]:text-gray-950 group-[.toaster]:border-gray-200 group-[.toaster]:shadow-lg',
          description: 'group-[.toast]:text-gray-500',
          actionButton: 'group-[.toast]:bg-gray-900 group-[.toast]:text-white',
          cancelButton: 'group-[.toast]:bg-gray-100 group-[.toast]:text-gray-500',
          error:   'group-[.toaster]:text-gray-950 group-[.toaster]:border-gray-200',
          success: 'group-[.toaster]:text-gray-950 group-[.toaster]:border-gray-200',
          warning: 'group-[.toaster]:text-gray-950 group-[.toaster]:border-gray-200',
          info:    'group-[.toaster]:text-gray-950 group-[.toaster]:border-gray-200',
        },
      }}
      {...props}
    />
  )
}
