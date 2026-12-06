include $(TOPDIR)/rules.mk

PKG_VERSION:=$(if $(THUNDER_BUILD_DATE),$(THUNDER_BUILD_DATE),$(shell TZ=Asia/Shanghai date +%Y%m%d))
PKG_RELEASE:=$(if $(THUNDER_BUILD_REVISION),$(THUNDER_BUILD_REVISION),1)
PKG_PO_VERSION:=$(PKG_VERSION)-r$(PKG_RELEASE)

LUCI_TITLE:=LuCI support for Thunder
LUCI_DESCRIPTION:=Configure and monitor the Thunder remote download service.
LUCI_DEPENDS:=+luci-base +rpcd-mod-ucode +ucode-mod-fs +ucode-mod-uci +thunder
LUCI_PKGARCH:=all
PKG_LICENSE:=MIT
PKG_MAINTAINER:=Voya9e

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature

