// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Script.sol";
import {SwapIntentVerifierV2} from "../build/SwapIntentVerifierV2.sol";

contract DeploySwapIntentV2Verifier is Script {
    function run() external {
        uint256 deployerPrivateKey = vm.envUint("AGENT_PRIVATE_KEY");

        vm.startBroadcast(deployerPrivateKey);

        SwapIntentVerifierV2 verifier = new SwapIntentVerifierV2();

        vm.stopBroadcast();

        console.log("SwapIntentVerifierV2 deployed at:", address(verifier));
    }
}
