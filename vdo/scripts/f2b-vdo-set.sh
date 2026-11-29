#!/bin/sh
# fail2ban ban set for the /ws handshake endpoint.
#
# Deliberately scoped with "ct state new": an IP ban refuses NEW connections
# only, so a live call that already holds a WebSocket keeps working even if
# someone else behind the same NAT gets the address banned.
set -u
NFT=/usr/sbin/nft

case "$1" in
  start)
    $NFT add table inet f2b-vdo 2>/dev/null
    $NFT add chain inet f2b-vdo input '{ type filter hook input priority -1 ; }' 2>/dev/null
    $NFT add set inet f2b-vdo v4 '{ type ipv4_addr ; }' 2>/dev/null
    $NFT add set inet f2b-vdo v6 '{ type ipv6_addr ; }' 2>/dev/null
    $NFT add rule inet f2b-vdo input ip saddr @v4 tcp dport '{ 80, 443 }' ct state new reject with icmp port-unreachable 2>/dev/null
    $NFT add rule inet f2b-vdo input ip6 saddr @v6 tcp dport '{ 80, 443 }' ct state new reject with tcp reset 2>/dev/null
    ;;
  stop)
    $NFT delete table inet f2b-vdo 2>/dev/null
    ;;
  add)
    case "$2" in
      *:*) $NFT add element inet f2b-vdo v6 "{ $2 }" ;;
      *)   $NFT add element inet f2b-vdo v4 "{ $2 }" ;;
    esac
    ;;
  del)
    case "$2" in
      *:*) $NFT delete element inet f2b-vdo v6 "{ $2 }" 2>/dev/null ;;
      *)   $NFT delete element inet f2b-vdo v4 "{ $2 }" 2>/dev/null ;;
    esac
    ;;
esac
