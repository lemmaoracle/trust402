// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Script.sol";
import {SwapIntentVerifierV5} from "../build/SwapIntentVerifierV5.sol";

contract DeploySwapIntentV5Verifier is Script {
    function run() external {
        uint256 deployerPrivateKey = vm.envUint("AGENT_PRIVATE_KEY");

        vm.startBroadcast(deployerPrivateKey);

        SwapIntentVerifierV5 verifier = new SwapIntentVerifierV5();

        vm.stopBroadcast();

        console.log("SwapIntentVerifierV5 deployed at:", address(verifier));
    }
}
