class SocialError(RuntimeError):
    """说给人听的原因，可以直接显示。"""


class Moved(SocialError):
    """发送前发现对话已经变了，什么都没发。"""
