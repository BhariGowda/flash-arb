// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;
interface T { function balanceOf(address) external view returns (uint256); }
contract Probe {
  function send(address t, address to, uint256 a) public {
    (bool ok, bytes memory r) = t.call(abi.encodeWithSignature("transfer(address,uint256)", to, a));
    require(ok && (r.length == 0 || abi.decode(r, (bool))), "transfer failed");
  }
  function run(address t, address peer, uint256 a) external returns (uint256 got, uint256 back) {
    uint256 b = T(t).balanceOf(peer); send(t, peer, a); got = T(t).balanceOf(peer) - b;
    b = T(t).balanceOf(address(this)); Probe(peer).send(t, address(this), got); back = T(t).balanceOf(address(this)) - b;
  }
}
