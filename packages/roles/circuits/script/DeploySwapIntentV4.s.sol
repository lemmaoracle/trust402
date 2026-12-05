// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Script.sol";
import {SwapIntentVerifierV4} from "../build/SwapIntentVerifierV4.sol";

contract DeploySwapIntentV4Verifier is Script {
    function run() external {
        uint256 deployerPrivateKey = vm.envUint("AGENT_PRIVATE_KEY");

        vm.startBroadcast(deployerPrivateKey);

        SwapIntentVerifierV4 verifier = new SwapIntentVerifierV4();

        vm.stopBroadcast();

        console.log("SwapIntentVerifierV4 deployed at:", address(verifier));
    }
}
