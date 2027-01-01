//! Which addresses of this PC a phone or a friend can reach: the home network, or a private one like Tailscale.
use std::net::Ipv4Addr;
use windows::Win32::{
    NetworkManagement::{
        IpHelper::{GetAdaptersAddresses, GAA_FLAG_INCLUDE_GATEWAYS, GAA_FLAG_SKIP_ANYCAST, GAA_FLAG_SKIP_DNS_SERVER, GAA_FLAG_SKIP_MULTICAST, IP_ADAPTER_ADDRESSES_LH},
        Ndis::IfOperStatusUp,
    },
    Networking::WinSock::{AF_INET, SOCKADDR_IN},
};

const ETHERNET: u32 = 6;
const WIFI: u32 = 71;
const TOO_SMALL: u32 = 111;

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Kind { Home, Private }

/// The range Tailscale uses, 100.64 to 100.127.
fn shared(ip: Ipv4Addr) -> bool {
    let [a, b, ..] = ip.octets();
    a == 100 && (64..128).contains(&b)
}

/// Public addresses never count: a PC that hangs directly on the internet must not open anything.
fn kind(name: &str, if_type: u32, gateway: bool, ip: Ipv4Addr) -> Option<Kind> {
    let name = name.to_ascii_lowercase();
    if name.contains("tailscale") && shared(ip) || name.contains("zerotier") && ip.is_private() {
        return Some(Kind::Private);
    }
    (gateway && ip.is_private() && (if_type == ETHERNET || if_type == WIFI)).then_some(Kind::Home)
}

pub fn addresses() -> Vec<(Kind, Ipv4Addr)> {
    // Debug builds stay on this PC, so testing never brings up the firewall question.
    if cfg!(debug_assertions) && std::env::var_os("FROSTY_LINK_LAN").is_none() {
        return vec![(Kind::Home, Ipv4Addr::LOCALHOST)];
    }
    let mut found = adapters();
    found.sort();
    found.truncate(4);
    found
}

fn adapters() -> Vec<(Kind, Ipv4Addr)> {
    let flags = GAA_FLAG_INCLUDE_GATEWAYS | GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
    let mut size = 32 * 1024u32;
    let mut found = Vec::new();
    for _ in 0..3 {
        // u64 keeps the buffer aligned for the structures Windows writes into it.
        let mut buffer = vec![0u64; size as usize / 8 + 1];
        let first = buffer.as_mut_ptr().cast::<IP_ADAPTER_ADDRESSES_LH>();
        // SAFETY: the buffer is at least `size` bytes, aligned, and outlives every pointer read below.
        let answer = unsafe { GetAdaptersAddresses(AF_INET.0 as u32, flags, None, Some(first), &mut size) };
        if answer == TOO_SMALL { continue; }
        if answer != 0 { break; }
        let mut next = first;
        while let Some(adapter) = unsafe { next.as_ref() } {
            next = adapter.Next;
            if adapter.OperStatus != IfOperStatusUp { continue; }
            let name = unsafe { format!("{} {}", adapter.Description.to_string().unwrap_or_default(), adapter.FriendlyName.to_string().unwrap_or_default()) };
            let mut unicast = adapter.FirstUnicastAddress;
            while let Some(entry) = unsafe { unicast.as_ref() } {
                unicast = entry.Next;
                let Some(address) = (unsafe { entry.Address.lpSockaddr.cast::<SOCKADDR_IN>().as_ref() }) else { continue };
                if address.sin_family != AF_INET { continue; }
                let ip = Ipv4Addr::from(unsafe { address.sin_addr.S_un.S_addr }.to_ne_bytes());
                if let Some(kind) = kind(&name, adapter.IfType, !adapter.FirstGatewayAddress.is_null(), ip) { found.push((kind, ip)); }
            }
        }
        break;
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_private_addresses() {
        let ip = |text: &str| text.parse().unwrap();
        assert_eq!(kind("Intel Wi-Fi", WIFI, true, ip("192.168.1.5")), Some(Kind::Home));
        assert_eq!(kind("Intel Ethernet", ETHERNET, true, ip("10.0.0.4")), Some(Kind::Home));
        assert_eq!(kind("Tailscale Tunnel", 53, false, ip("100.101.4.5")), Some(Kind::Private));
        assert_eq!(kind("Intel Ethernet", ETHERNET, true, ip("84.12.4.5")), None);
        assert_eq!(kind("Intel Ethernet", ETHERNET, true, ip("100.101.4.5")), None);
        assert_eq!(kind("Hyper-V Virtual Ethernet", ETHERNET, false, ip("172.20.0.1")), None);
        assert_eq!(kind("Some VPN", 53, true, ip("10.8.0.2")), None);
    }

    #[test]
    fn windows_answers() {
        // Reading the list opens nothing. A PC without a network simply has none.
        assert!(adapters().iter().all(|(_, ip)| ip.is_private() || shared(*ip)));
        assert_eq!(addresses(), vec![(Kind::Home, Ipv4Addr::LOCALHOST)]);
    }
}
