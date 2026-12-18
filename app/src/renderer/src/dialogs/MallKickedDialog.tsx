import Modal from './Modal'

interface Props {
  onClose: () => void
}

/** 账号在另一台电脑登录后，本机被顶下线时的提示。 */
export default function MallKickedDialog({ onClose }: Props) {
  return (
    <Modal
      title="账号已在其他设备登录"
      onClose={onClose}
      width={420}
      testId="mall-kicked"
      footer={
        <button
          type="button"
          onClick={onClose}
          style={{
            padding: '7px 16px',
            borderRadius: 6,
            border: '1px solid #2E6E93',
            background: '#2E6E93',
            color: '#fff',
            cursor: 'pointer',
            fontSize: 13,
            fontFamily: 'inherit'
          }}
        >
          知道了
        </button>
      }
    >
      <div style={{ fontSize: 13, lineHeight: 1.7, color: '#1A1B1C' }}>
        您的账号已在其他设备登录，本机已退出登录并切换为只读。如需继续编辑，请重新登录。
      </div>
    </Modal>
  )
}
